import Foundation

/// Next and previous station in the queue. The rule is the one of `neighbourFavorite` in
/// `src/lib/library.ts`; `plugins/media/fixtures/neighbour.json` pins all implementations.
enum Neighbour {
  static func id(_ ids: [String], current: String?, delta: Int) -> String? {
    if ids.isEmpty { return nil }
    // Unknown or no current station: start at the first (next) or last (previous) entry.
    guard let current = current, let index = ids.firstIndex(of: current) else {
      return delta > 0 ? ids.first : ids.last
    }
    let count = ids.count
    return ids[(((index + delta) % count) + count) % count]
  }
}

/// Waits before the reconnect attempts; after the last one the player gives up (as
/// `RETRY_DELAYS_MS` in the web player and `Retry` on Android).
enum Retry {
  static let delays: [TimeInterval] = [1, 2, 4, 8, 15]
}

/// URLs of the local stream proxy; same shape and parameter order as `proxied()` in
/// `platform.ts` and `ProxyUrls` on Android. Query values are encoded like Java's
/// `URLEncoder` (unreserved: letters, digits and `.-*_`), which the proxy decodes as a form.
enum ProxyUrls {
  private static let unreserved: CharacterSet = {
    var set = CharacterSet(
      charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
    set.insert(charactersIn: ".-*_")
    return set
  }()

  static func encode(_ value: String) -> String {
    value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? ""
  }

  static func stream(base: String, token: String, url: String, session: Int) -> String {
    "\(base)/stream?t=\(encode(token))&u=\(encode(url))&s=\(session)"
  }

  static func hls(base: String, token: String, url: String) -> String {
    "\(base)/hls?t=\(encode(token))&u=\(encode(url))"
  }

  static func logo(base: String, token: String, url: String) -> String {
    "\(base)/logo?t=\(encode(token))&u=\(encode(url))"
  }

  /// The web view hands over the logo as a proxy URL of the moment it was rendered. The proxy
  /// may have been restarted since (new port and token), so only the logo address inside is
  /// kept and the URL is built again from the current configuration. Anything that is not a
  /// proxy logo URL yields nil: the player never fetches other addresses.
  static func artwork(from artworkUrl: String, base: String, token: String) -> URL? {
    guard !artworkUrl.isEmpty,
      let parts = URLComponents(string: artworkUrl),
      parts.path == "/logo",
      let raw = parts.queryItems?.first(where: { $0.name == "u" })?.value,
      case let logo = raw.replacingOccurrences(of: "+", with: " "),
      !logo.isEmpty
    else { return nil }
    return URL(string: self.logo(base: base, token: token, url: logo))
  }
}

/// Where the Rust shell says the proxy listens; set by `configure`.
struct ProxyConfig: Equatable {
  let base: String
  let token: String
}
