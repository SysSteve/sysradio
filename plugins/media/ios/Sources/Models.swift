import Foundation

/// The part of a station the native side needs (see `NativeStation` in `native-media.ts`).
struct Station: Decodable, Equatable {
  let id: String
  let name: String
  let url: String
  let hls: Bool
  let artworkUrl: String

  private enum Keys: String, CodingKey { case id, name, url, hls, artworkUrl }

  init(id: String, name: String, url: String, hls: Bool = false, artworkUrl: String = "") {
    self.id = id
    self.name = name
    self.url = url
    self.hls = hls
    self.artworkUrl = artworkUrl
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    id = try c.decode(String.self, forKey: .id)
    name = try c.decode(String.self, forKey: .name)
    url = try c.decode(String.self, forKey: .url)
    hls = try c.decodeIfPresent(Bool.self, forKey: .hls) ?? false
    artworkUrl = try c.decodeIfPresent(String.self, forKey: .artworkUrl) ?? ""
  }
}

/// Playback state reported to the web view (`NativeState`). Missing values go out as `null`,
/// never as a missing key, exactly as on Android.
struct RadioState: Encodable, Equatable {
  let status: String
  let stationId: String?
  let title: String
  let sleepUntil: Int64?

  private enum Keys: String, CodingKey { case status, stationId, title, sleepUntil }

  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Keys.self)
    try c.encode(status, forKey: .status)
    if let stationId = stationId {
      try c.encode(stationId, forKey: .stationId)
    } else {
      try c.encodeNil(forKey: .stationId)
    }
    try c.encode(title, forKey: .title)
    if let sleepUntil = sleepUntil {
      try c.encode(sleepUntil, forKey: .sleepUntil)
    } else {
      try c.encodeNil(forKey: .sleepUntil)
    }
  }
}

enum Status {
  static let idle = "idle"
  static let connecting = "connecting"
  static let playing = "playing"
  static let reconnecting = "reconnecting"
  static let error = "error"
}
