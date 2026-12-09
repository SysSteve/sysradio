import AVFoundation
import MediaPlayer
import UIKit
import os.log

/// The radio logic behind the lock screen, the control centre and the web view: one live
/// station, reconnects with backoff, queue, sleep timer. It lives as long as the process and
/// needs no web view. "Stop" always disconnects; "play" always starts live.
/// All calls on the main thread. Never logs URLs (they carry the proxy token) or titles.
final class RadioEngine {
  private let log = Logger(subsystem: "de.syssteve.sysradio.media", category: "engine")
  private let player = AVPlayer()
  private let onChange: (RadioState) -> Void
  private let now: () -> Date

  private(set) var station: Station?
  private var queue: [Station] = []
  private var config: ProxyConfig?
  private var session = 0
  private var attempt = 0
  private var status = Status.idle
  private var title = ""
  private var sleepUntil: Int64?
  private var volume: Float = 0.8
  private var muted = false
  /// An interruption (call, alarm, Siri) disconnected us while we were playing.
  private var resumeAfterInterruption = false

  private var retry: DispatchWorkItem?
  private var sleepStop: DispatchWorkItem?
  private var stallWatch: DispatchWorkItem?
  private var observations: [NSKeyValueObservation] = []
  private var itemObservers: [NSObjectProtocol] = []
  private var systemObservers: [NSObjectProtocol] = []

  private var artwork: [String: MPMediaItemArtwork] = [:]
  private let images = URLSession(configuration: {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 10
    return configuration
  }())

  /// A connection that delivers nothing for this long counts as dropped.
  static let stallLimit: TimeInterval = 20
  private static let maxArtworkBytes = 1_048_576
  private static let appName = "SysRadio"

  init(now: @escaping () -> Date = Date.init, onChange: @escaping (RadioState) -> Void) {
    self.now = now
    self.onChange = onChange
    player.automaticallyWaitsToMinimizeStalling = true
    do {
      // `.playback` keeps the sound going with the screen locked and the mute switch on
      // (together with `UIBackgroundModes` = `audio`).
      try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
    } catch {
      log.error("audio session category failed: \(error.localizedDescription, privacy: .public)")
    }
    observeSystem()
    setUpRemoteCommands()
  }

  var isActive: Bool {
    status == Status.connecting || status == Status.playing || status == Status.reconnecting
  }

  func state() -> RadioState {
    RadioState(status: status, stationId: station?.id, title: title, sleepUntil: sleepUntil)
  }

  // MARK: Commands

  func configure(_ next: ProxyConfig) {
    config = next
  }

  func play(_ next: Station) {
    station = next
    title = ""
    attempt = 0
    resumeAfterInterruption = false
    connect(Status.connecting)
    loadArtwork(for: next)
  }

  /// From the lock screen or a headset key: starts the last station live again.
  func resume() {
    if isActive { return }
    if let station = station { play(station) }
  }

  func playNeighbour(_ delta: Int) {
    guard let id = Neighbour.id(queue.map { $0.id }, current: station?.id, delta: delta),
      let next = queue.first(where: { $0.id == id })
    else { return }
    play(next)
  }

  /// "Stop means disconnect": nothing keeps running, the next play starts live.
  func disconnect() {
    stop(userInitiated: true)
  }

  func setQueue(_ stations: [Station]) {
    queue = stations
  }

  func setVolume(_ value: Double, muted mute: Bool) {
    volume = Float(min(1, max(0, value)))
    muted = mute
    player.volume = muted ? 0 : volume
  }

  func setSleepTimer(untilMs: Int64?) {
    sleepStop?.cancel()
    sleepStop = nil
    sleepUntil = untilMs
    if let untilMs = untilMs {
      let wait = TimeInterval(untilMs) / 1000 - now().timeIntervalSince1970
      let fire = DispatchWorkItem { [weak self] in
        guard let self = self else { return }
        self.sleepStop = nil
        self.sleepUntil = nil
        if self.isActive { self.disconnect() } else { self.publish() }
      }
      if wait <= 0 {
        fire.perform()
        return
      }
      sleepStop = fire
      DispatchQueue.main.asyncAfter(deadline: .now() + wait, execute: fire)
    }
    publish()
  }

  /// "Now playing" from the proxy; titles of older connections are ignored.
  func onTitle(session forSession: String, text: String) {
    guard isActive, forSession == String(session), text != title else { return }
    title = text
    refreshNowPlaying()
    publish()
  }

  /// The app is being closed (swiped away from the app switcher while it runs): stop for good.
  func terminate() {
    stop(userInitiated: true)
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    MPNowPlayingInfoCenter.default().playbackState = .stopped
  }

  // MARK: Connection

  private func connect(_ next: String) {
    cancelRetry()
    cancelStallWatch()
    guard let st = station else { return }
    guard let config = config else {
      giveUp()
      return
    }
    tearDownItem()
    session += 1
    activateSession()
    let address =
      st.hls
      ? ProxyUrls.hls(base: config.base, token: config.token, url: st.url)
      : ProxyUrls.stream(base: config.base, token: config.token, url: st.url, session: session)
    guard let url = URL(string: address) else {
      giveUp()
      return
    }
    let item = AVPlayerItem(url: url)
    watch(item, connection: session)
    player.volume = muted ? 0 : volume
    player.replaceCurrentItem(with: item)
    player.play()
    setStatus(next)
  }

  private func watch(_ item: AVPlayerItem, connection id: Int) {
    observations.append(
      item.observe(\.status, options: [.new]) { [weak self] item, _ in
        guard let self = self, id == self.session, item.status == .failed else { return }
        self.dropped()
      })
    observations.append(
      player.observe(\.timeControlStatus, options: [.new]) { [weak self] player, _ in
        guard let self = self, id == self.session else { return }
        self.timeControlChanged(player.timeControlStatus)
      })
    let center = NotificationCenter.default
    for name in [AVPlayerItem.failedToPlayToEndTimeNotification, AVPlayerItem.didPlayToEndTimeNotification] {
      itemObservers.append(
        center.addObserver(forName: name, object: item, queue: .main) { [weak self] _ in
          guard let self = self, id == self.session else { return }
          self.dropped()
        })
    }
  }

  private func timeControlChanged(_ control: AVPlayer.TimeControlStatus) {
    guard isActive else { return }
    switch control {
    case .playing:
      cancelStallWatch()
      attempt = 0
      setStatus(Status.playing)
    case .waitingToPlayAtSpecifiedRate:
      startStallWatch()
    case .paused:
      break
    @unknown default:
      break
    }
  }

  private func startStallWatch() {
    if stallWatch != nil { return }
    let id = session
    let watch = DispatchWorkItem { [weak self] in
      guard let self = self, id == self.session else { return }
      self.stallWatch = nil
      self.dropped()
    }
    stallWatch = watch
    DispatchQueue.main.asyncAfter(deadline: .now() + RadioEngine.stallLimit, execute: watch)
  }

  private func cancelStallWatch() {
    stallWatch?.cancel()
    stallWatch = nil
  }

  private func dropped() {
    if !isActive { return }
    // The error of a connection we already replaced.
    if status == Status.reconnecting && retry != nil { return }
    if attempt >= Retry.delays.count {
      giveUp()
      return
    }
    let wait = Retry.delays[attempt]
    attempt += 1
    cancelStallWatch()
    tearDownItem()
    setStatus(Status.reconnecting)
    let again = DispatchWorkItem { [weak self] in
      guard let self = self else { return }
      self.retry = nil
      self.connect(Status.reconnecting)
    }
    retry = again
    DispatchQueue.main.asyncAfter(deadline: .now() + wait, execute: again)
  }

  private func giveUp() {
    cancelRetry()
    cancelStallWatch()
    title = ""
    tearDownItem()
    setStatus(Status.error)
  }

  private func stop(userInitiated: Bool) {
    cancelRetry()
    cancelStallWatch()
    session += 1  // titles of the old connection are stale from now on
    title = ""
    attempt = 0
    if userInitiated { resumeAfterInterruption = false }
    tearDownItem()
    deactivateSession()
    setStatus(Status.idle)
  }

  private func tearDownItem() {
    observations.forEach { $0.invalidate() }
    observations.removeAll()
    itemObservers.forEach { NotificationCenter.default.removeObserver($0) }
    itemObservers.removeAll()
    player.pause()
    player.replaceCurrentItem(with: nil)
  }

  private func cancelRetry() {
    retry?.cancel()
    retry = nil
  }

  private func setStatus(_ next: String) {
    status = next
    refreshNowPlaying()
    publish()
  }

  private func publish() { onChange(state()) }

  // MARK: Audio session, interruptions, route changes

  private func activateSession() {
    do {
      try AVAudioSession.sharedInstance().setActive(true)
    } catch {
      log.error("audio session activation failed: \(error.localizedDescription, privacy: .public)")
    }
  }

  private func deactivateSession() {
    // Lets other audio that we interrupted carry on.
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func observeSystem() {
    let center = NotificationCenter.default
    systemObservers.append(
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) {
        [weak self] note in
        guard let info = note.userInfo,
          let raw = info[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: raw)
        else { return }
        let options = (info[AVAudioSessionInterruptionOptionKey] as? UInt)
          .map(AVAudioSession.InterruptionOptions.init(rawValue:)) ?? []
        switch type {
        case .began: self?.interruptionBegan()
        case .ended: self?.interruptionEnded(shouldResume: options.contains(.shouldResume))
        @unknown default: break
        }
      })
    systemObservers.append(
      center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) {
        [weak self] note in
        guard let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
          AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable
        else { return }
        // Headphones pulled out: stop instead of playing out loud.
        if self?.isActive == true { self?.disconnect() }
      })
    systemObservers.append(
      center.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: .main) {
        [weak self] _ in self?.terminate()
      })
  }

  private func interruptionBegan() {
    guard isActive else { return }
    resumeAfterInterruption = true
    stop(userInitiated: false)
  }

  private func interruptionEnded(shouldResume: Bool) {
    let again = resumeAfterInterruption
    resumeAfterInterruption = false
    // Back live, never from where it stopped.
    if again && shouldResume, let station = station { play(station) }
  }

  // MARK: Lock screen and control centre

  private func setUpRemoteCommands() {
    let commands = MPRemoteCommandCenter.shared()
    func handle(_ command: MPRemoteCommand, _ action: @escaping (RadioEngine) -> Void) {
      command.isEnabled = true
      command.addTarget { [weak self] _ in
        DispatchQueue.main.async {
          if let self = self { action(self) }
        }
        return .success
      }
    }
    handle(commands.playCommand) { $0.resume() }
    handle(commands.pauseCommand) { $0.disconnect() }
    handle(commands.stopCommand) { $0.disconnect() }
    handle(commands.togglePlayPauseCommand) { engine in
      if engine.isActive { engine.disconnect() } else { engine.resume() }
    }
    handle(commands.nextTrackCommand) { $0.playNeighbour(1) }
    handle(commands.previousTrackCommand) { $0.playNeighbour(-1) }
    // A live radio has nothing to seek in.
    for command in [
      commands.seekForwardCommand, commands.seekBackwardCommand, commands.skipForwardCommand,
      commands.skipBackwardCommand, commands.changePlaybackPositionCommand,
      commands.changePlaybackRateCommand,
    ] {
      command.isEnabled = false
    }
  }

  /// What the lock screen and the control centre show: station and title, a live stream, and
  /// "paused" (the Play button stays) once we are disconnected.
  private func refreshNowPlaying() {
    let center = MPNowPlayingInfoCenter.default()
    guard let st = station else {
      center.nowPlayingInfo = nil
      center.playbackState = .stopped
      return
    }
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: title.isEmpty ? st.name : title,
      MPMediaItemPropertyArtist: title.isEmpty ? RadioEngine.appName : st.name,
      MPNowPlayingInfoPropertyIsLiveStream: true,
      MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
      MPNowPlayingInfoPropertyPlaybackRate: isActive ? 1.0 : 0.0,
      MPNowPlayingInfoPropertyDefaultPlaybackRate: 1.0,
    ]
    let art = artwork[st.id]
    if let art = art { info[MPMediaItemPropertyArtwork] = art }
    center.nowPlayingInfo = info
    center.playbackState = isActive ? .playing : .paused
    // Facts only: no title, no address.
    log.info(
      "now playing set: artwork \(art != nil ? "yes" : "no", privacy: .public), \(self.isActive ? "playing" : "paused", privacy: .public), live"
    )
  }

  /// The logo comes from the proxy (it only serves raster images up to 1 MB), never from the
  /// station's own address.
  private func loadArtwork(for st: Station) {
    guard artwork[st.id] == nil, let config = config,
      let url = ProxyUrls.artwork(from: st.artworkUrl, base: config.base, token: config.token)
    else { return }
    let id = st.id
    images.dataTask(with: url) { [weak self] data, response, _ in
      guard let data = data, data.count <= RadioEngine.maxArtworkBytes,
        (response as? HTTPURLResponse)?.statusCode == 200,
        let image = UIImage(data: data)
      else { return }
      DispatchQueue.main.async {
        guard let self = self else { return }
        if self.artwork.count > 50 { self.artwork.removeAll() }
        self.artwork[id] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        if self.station?.id == id { self.refreshNowPlaying() }
      }
    }.resume()
  }
}
