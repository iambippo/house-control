import XCTest
@testable import HouseCore

final class HomeDashboardTests: XCTestCase {
    func testServiceKinds() {
        XCTAssertEqual(HomeDashboard.kind(ofService: "00000045-0000-1000-8000-0026bb765291"), .lock)
        XCTAssertEqual(HomeDashboard.kind(ofService: "00000082-0000-1000-8000-0026BB765291"), .humidity)
        XCTAssertEqual(HomeDashboard.kind(ofService: "0000004A-0000-1000-8000-0026BB765291"), .climate)
        XCTAssertNil(HomeDashboard.kind(ofService: "00000000-0000-1000-8000-0026BB765291"))
        XCTAssertEqual(HomeKitMapper.name(ofCharacteristic: "00000010-0000-1000-8000-0026BB765291"), "currentHumidity")
        XCTAssertEqual(HomeKitMapper.name(ofCharacteristic: "0000001D-0000-1000-8000-0026BB765291"), "lockCurrent")
    }

    func testLockState() {
        XCTAssertEqual(HomeDashboard.lockState(1), "locked")
        XCTAssertEqual(HomeDashboard.lockState(NSNumber(value: 0)), "unlocked")
        XCTAssertEqual(HomeDashboard.lockState(2), "jammed")
        XCTAssertEqual(HomeDashboard.lockState(nil), "unknown")
        XCTAssertEqual(HomeDashboard.lockWrite(locked: true).0, "lockTarget")
        XCTAssertEqual(HomeDashboard.lockWrite(locked: false).1 as? Int, 0)
    }

    func testSnapshotGroupsRoomsInHomeOrder() {
        let items: [HomeDashboard.Item] = [
            .init(id: "l1", name: "Decke", room: "Wohnzimmer", kind: .light, values: ["on": true, "brightness": 70]),
            .init(id: "o1", name: "TV", room: "Wohnzimmer", kind: .outlet, values: ["on": false]),
            .init(id: "t1", name: "Thermostat", room: "Wohnzimmer", kind: .climate,
                  values: ["targetHeatingCooling": 1, "targetTemperature": 21.0, "currentTemperature": 21.43,
                           "currentHumidity": 48.4], thermostat: true),
            .init(id: "s1", name: "HomePod", room: "Küche", kind: .temperature, values: ["currentTemperature": 20.6]),
            .init(id: "h1", name: "HomePod", room: "Küche", kind: .humidity, values: ["currentHumidity": 55]),
            .init(id: "n1", name: "Haustür", room: "Flur", kind: .lock, values: ["lockCurrent": 1]),
        ]
        let snap = HomeDashboard.snapshot(home: "Zuhause", items: items, roomOrder: ["Flur", "Küche", "Wohnzimmer"],
                                          scenes: [(id: "a", name: "Gute Nacht")])
        let rooms = snap["rooms"] as? [[String: Any]] ?? []
        // The hall holds only the lock, which is listed apart: no room card for it.
        XCTAssertEqual(rooms.map { $0["name"] as? String }, ["Küche", "Wohnzimmer"])

        let kitchen = rooms[0]
        XCTAssertEqual(kitchen["temperature"] as? Double, 20.6)
        XCTAssertEqual(kitchen["humidity"] as? Double, 55)
        XCTAssertNil(kitchen["climate"])

        let living = rooms[1]
        XCTAssertEqual(living["temperature"] as? Double, 21.4)
        XCTAssertEqual(living["humidity"] as? Double, 48)
        let lights = living["lights"] as? [[String: Any]] ?? []
        XCTAssertEqual(lights.map { $0["name"] as? String }, ["Decke", "TV"])
        XCTAssertEqual(lights[0]["on"] as? Bool, true)
        XCTAssertEqual(lights[0]["brightness"] as? Double, 0.7)
        XCTAssertEqual(lights[1]["outlet"] as? Bool, true)
        let climate = living["climate"] as? [String: Any]
        XCTAssertEqual(climate?["mode"] as? String, "heat")
        XCTAssertEqual(climate?["target"] as? Double, 21)

        let locks = snap["locks"] as? [[String: Any]] ?? []
        XCTAssertEqual(locks.first?["state"] as? String, "locked")
        XCTAssertEqual((snap["scenes"] as? [[String: Any]])?.first?["name"] as? String, "Gute Nacht")
    }
}
