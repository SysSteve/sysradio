import XCTest

@testable import tauri_plugin_sysradio_media

final class MediaLogicTests: XCTestCase {
  /// `swift test` and Xcode run tests from different directories; the path of this file is stable.
  private func fixture() throws -> [String: Any] {
    let file = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("fixtures/neighbour.json")
    let data = try Data(contentsOf: file)
    return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
  }

  func testNeighbourFollowsTheSharedFixture() throws {
    let cases = try XCTUnwrap(fixture()["cases"] as? [[String: Any]])
    XCTAssertGreaterThanOrEqual(cases.count, 10)
    for item in cases {
      let name = item["name"] as? String ?? "?"
      let queue = item["queue"] as? [String] ?? []
      let current = item["current"] as? String
      let expect = item["expect"] as? String
      let delta = try XCTUnwrap(item["delta"] as? Int)
      XCTAssertEqual(Neighbour.id(queue, current: current, delta: delta), expect, name)
    }
  }

  func testRetryWaitsAsTheWebPlayerDoes() {
    // RETRY_DELAYS_MS in src/lib/player.svelte.ts
    XCTAssertEqual(Retry.delays, [1, 2, 4, 8, 15])
  }

  func testStreamUrlHasTokenUrlAndSessionInThisOrder() {
    XCTAssertEqual(
      ProxyUrls.stream(
        base: "http://127.0.0.1:5000", token: "abc", url: "http://example.org/live?a=1&b=2", session: 7),
      "http://127.0.0.1:5000/stream?t=abc&u=http%3A%2F%2Fexample.org%2Flive%3Fa%3D1%26b%3D2&s=7")
  }

  func testHlsUrlHasNoSession() {
    XCTAssertEqual(
      ProxyUrls.hls(base: "http://127.0.0.1:5000", token: "abc", url: "https://example.org/a.m3u8"),
      "http://127.0.0.1:5000/hls?t=abc&u=https%3A%2F%2Fexample.org%2Fa.m3u8")
  }

  func testArtworkIsRebuiltFromTheCurrentProxy() {
    // Logo URL as the web view built it before the proxy restarted (URLSearchParams: space is +).
    let old = "http://127.0.0.1:1111/logo?t=OLD&u=https%3A%2F%2Fexample.org%2Fa+b.png"
    let url = ProxyUrls.artwork(from: old, base: "http://127.0.0.1:2222", token: "NEW")
    XCTAssertEqual(
      url?.absoluteString, "http://127.0.0.1:2222/logo?t=NEW&u=https%3A%2F%2Fexample.org%2Fa%20b.png")
  }

  func testArtworkOnlyFromProxyLogoUrls() {
    let base = "http://127.0.0.1:2222"
    XCTAssertNil(ProxyUrls.artwork(from: "", base: base, token: "t"))
    XCTAssertNil(ProxyUrls.artwork(from: "https://example.org/a.png", base: base, token: "t"))
    XCTAssertNil(ProxyUrls.artwork(from: "http://127.0.0.1:1/stream?t=x&u=http%3A%2F%2Fa", base: base, token: "t"))
    XCTAssertNil(ProxyUrls.artwork(from: "http://127.0.0.1:1/logo?t=x", base: base, token: "t"))
  }

  func testStateJsonUsesNullForNothing() throws {
    func json(_ state: RadioState) throws -> [String: Any] {
      let data = try JSONEncoder().encode(state)
      return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
    let idle = try json(RadioState(status: "idle", stationId: nil, title: "", sleepUntil: nil))
    XCTAssertEqual(idle.count, 4)
    XCTAssertTrue(idle["stationId"] is NSNull)
    XCTAssertTrue(idle["sleepUntil"] is NSNull)
    XCTAssertEqual(idle["status"] as? String, "idle")
    let full = try json(
      RadioState(status: "playing", stationId: "s1", title: "Song", sleepUntil: 1_700_000_000_000))
    XCTAssertEqual(full["stationId"] as? String, "s1")
    XCTAssertEqual(full["sleepUntil"] as? Int64, 1_700_000_000_000)
  }

  func testStationDecodesWithOptionalFields() throws {
    let data = Data(#"{"id":"a","name":"A","url":"http://x"}"#.utf8)
    let station = try JSONDecoder().decode(Station.self, from: data)
    XCTAssertEqual(station, Station(id: "a", name: "A", url: "http://x", hls: false, artworkUrl: ""))
  }
}
