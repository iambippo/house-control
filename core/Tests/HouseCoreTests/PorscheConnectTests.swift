import XCTest
@testable import HouseCore

final class PorscheConnectTests: XCTestCase {
    func testLoginURLCarriesPKCEAndState() throws {
        // RFC 7636, appendix B.
        let login = PorscheConnect.Login(verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", state: "s1")
        XCTAssertEqual(login.challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
        let items = URLComponents(url: login.url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
        XCTAssertEqual(value("code_challenge"), login.challenge)
        XCTAssertEqual(value("code_challenge_method"), "S256")
        XCTAssertEqual(value("state"), "s1")
        XCTAssertEqual(value("redirect_uri"), PorscheConnect.redirectURI)
        XCTAssertTrue(value("scope")?.contains("offline_access") ?? false)
    }

    func testCodeOnlyFromTheRedirectOfThisLogin() {
        let login = PorscheConnect.Login(verifier: "v", state: "abc")
        XCTAssertEqual(login.code(from: URL(string: PorscheConnect.redirectURI + "?code=xyz&state=abc")!), "xyz")
        XCTAssertNil(login.code(from: URL(string: PorscheConnect.redirectURI + "?code=xyz&state=other")!))
        XCTAssertNil(login.code(from: URL(string: "https://identity.porsche.com/u/login?code=xyz&state=abc")!))
    }

    func testTokenKeepsOldRefreshToken() throws {
        let now = Date(timeIntervalSince1970: 1000)
        let token = try PorscheConnect.token(from: Data(#"{"access_token":"a","expires_in":3600}"#.utf8),
                                             keeping: "r", now: now)
        XCTAssertEqual(token, PorscheConnect.Token(access: "a", refresh: "r", expires: now.addingTimeInterval(3600)))
        XCTAssertTrue(token.isFresh(at: now))
        XCTAssertFalse(token.isFresh(at: now.addingTimeInterval(3570)))
        XCTAssertThrowsError(try PorscheConnect.token(from: Data("{}".utf8)))
    }

    func testRefreshRequestIsAForm() throws {
        let request = PorscheConnect.refreshRequest("a+b/c")
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.value(forHTTPHeaderField: "X-Client-ID"), PorscheConnect.xClientID)
        let body = String(decoding: request.httpBody ?? Data(), as: UTF8.self)
        XCTAssertTrue(body.contains("grant_type=refresh_token"))
        XCTAssertTrue(body.contains("refresh_token=a%2Bb%2Fc"))
    }

    func testCarReadsEnabledMeasurements() {
        let json: [String: Any] = [
            "vin": "WP0ZZZ", "modelName": "Taycan", "customName": "",
            "modelType": ["engine": "BEV"],
            "measurements": [
                ["key": "BATTERY_LEVEL", "status": ["isEnabled": true], "value": ["percent": 78]],
                ["key": "E_RANGE", "status": ["isEnabled": true], "value": ["kilometers": 312.4]],
                ["key": "CHARGING_RATE", "status": ["isEnabled": true], "value": ["chargingPower": 10.5, "chargingRate": 1.1]],
                ["key": "CHARGING_SUMMARY", "status": ["isEnabled": true], "value": ["mode": "DIRECT", "targetSoC": 80]],
                ["key": "LOCK_STATE_VEHICLE", "status": ["isEnabled": true], "value": ["isLocked": true]],
                ["key": "MILEAGE", "status": ["isEnabled": false], "value": ["kilometers": 12000]],
            ],
        ]
        let car = PorscheConnect.car(json)
        XCTAssertEqual(car["name"] as? String, "Taycan")
        XCTAssertEqual(car["battery"] as? Int, 78)
        XCTAssertEqual(car["range"] as? Int, 312)
        XCTAssertEqual(car["charging"] as? Bool, true)
        XCTAssertEqual(car["power"] as? Double, 10.5)
        XCTAssertEqual(car["target"] as? Int, 80)
        XCTAssertEqual(car["locked"] as? Bool, true)
        // Switched off in the car: left out.
        XCTAssertNil(car["mileage"])
        XCTAssertEqual(PorscheConnect.statusPath(vin: "WP0ZZZ"),
                       "/connect/v1/vehicles/WP0ZZZ?mf=BATTERY_LEVEL&mf=E_RANGE&mf=RANGE&mf=FUEL_LEVEL"
                       + "&mf=CHARGING_SUMMARY&mf=CHARGING_RATE&mf=LOCK_STATE_VEHICLE&mf=MILEAGE")
    }
}
