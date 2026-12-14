import Tauri
import UIKit
import WebKit
import os.log

struct PlayArgs: Decodable {
  let station: Station
}

struct VolumeArgs: Decodable {
  let volume: Double?
  let muted: Bool?
}

struct QueueArgs: Decodable {
  let stations: [Station]
}

struct SleepArgs: Decodable {
  let untilMs: Int64?
}

struct OnArgs: Decodable {
  let on: Bool
}

struct ConfigureArgs: Decodable {
  let base: String
  let token: String
}

struct TitleArgs: Decodable {
  let session: String
  let title: String
}

/// The web view's door to the native player. The engine does the work and keeps running
/// without the web view; its state leaves as the `state` event. Never logs URLs (they carry
/// the proxy token).
class MediaPlugin: Plugin {
  private let log = Logger(subsystem: "de.syssteve.sysradio.media", category: "plugin")
  private lazy var engine = RadioEngine { [weak self] state in
    // Without a listener (web view not up yet) the event goes nowhere; `getState` catches up.
    try? self?.trigger("state", data: state)
  }

  override init() {
    super.init()
    // The engine registers its audio session and remote commands on creation; do it up front
    // so the lock screen works even if the web view never asks.
    DispatchQueue.main.async { [weak self] in _ = self?.engine }
  }

  // MARK: Commands from the web view

  @objc public func play(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PlayArgs.self)
    onMain(invoke) { $0.play(args.station) }
  }

  @objc public func stop(_ invoke: Invoke) {
    onMain(invoke) { $0.disconnect() }
  }

  @objc public func setVolume(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(VolumeArgs.self)
    onMain(invoke) { $0.setVolume(args.volume ?? 0.8, muted: args.muted ?? false) }
  }

  @objc public func setQueue(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(QueueArgs.self)
    onMain(invoke) { $0.setQueue(args.stations) }
  }

  @objc public func setSleepTimer(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SleepArgs.self)
    onMain(invoke) { $0.setSleepTimer(untilMs: args.untilMs) }
  }

  /// Equalizer and spectrum are not available on iOS; the calls are accepted and ignored.
  @objc public func setEq(_ invoke: Invoke) {
    invoke.resolve()
  }

  @objc public func setSpectrum(_ invoke: Invoke) {
    invoke.resolve()
  }

  /// The stage is open and plays: the display must not dim or lock.
  @objc public func setKeepAwake(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(OnArgs.self)
    DispatchQueue.main.async {
      UIApplication.shared.isIdleTimerDisabled = args.on
      invoke.resolve()
    }
  }

  /// Android only (hides the system bars); on iOS the status bar stays, so this does nothing.
  @objc public func setImmersive(_ invoke: Invoke) {
    invoke.resolve()
  }

  @objc public func getState(_ invoke: Invoke) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return invoke.reject("player not available") }
      invoke.resolve(self.engine.state())
    }
  }

  @objc public func deviceInfo(_ invoke: Invoke) {
    invoke.resolve(["tv": false])
  }

  /// Android only (back to the home screen without closing the app); iOS has no such thing.
  @objc public func moveToBack(_ invoke: Invoke) {
    invoke.resolve()
  }

  /// Android only (ends the app); iOS apps are never quit by the app itself.
  @objc public func quit(_ invoke: Invoke) {
    invoke.resolve()
  }

  // MARK: From the Rust shell (not callable by the web view)

  @objc public func configure(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ConfigureArgs.self)
    onMain(invoke) { $0.configure(ProxyConfig(base: args.base, token: args.token)) }
  }

  @objc public func title(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TitleArgs.self)
    onMain(invoke) { $0.onTitle(session: args.session, text: args.title) }
  }

  private func onMain(_ invoke: Invoke, _ action: @escaping (RadioEngine) -> Void) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return invoke.reject("player not available") }
      action(self.engine)
      invoke.resolve()
    }
  }
}

@_cdecl("init_plugin_sysradio_media")
func initPlugin() -> Plugin {
  MediaPlugin()
}
