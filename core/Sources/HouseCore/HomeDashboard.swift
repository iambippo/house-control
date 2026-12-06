import Foundation

/// The wall dashboard's view of Apple Home: its rooms with their lights, outlets, temperature,
/// humidity and heating, the home's locks and scenes. Built from plain values, so it can be
/// tested anywhere; `HomeKitService.dashboard()` feeds it on the iPhone and iPad.
///
/// Unlike the 3D view it needs no floor plan: rooms and devices are the ones the Home app has.
public enum HomeDashboard {
    public enum Kind: String {
        case light, outlet, climate, temperature, humidity, lock
    }

    /// The services the dashboard shows, by HomeKit service type.
    public static let serviceKinds: [String: Kind] = [
        "00000043-0000-1000-8000-0026BB765291": .light,       // Lightbulb
        "00000047-0000-1000-8000-0026BB765291": .outlet,      // Outlet
        "00000049-0000-1000-8000-0026BB765291": .outlet,      // Switch
        "000000BC-0000-1000-8000-0026BB765291": .climate,     // Heater Cooler
        "0000004A-0000-1000-8000-0026BB765291": .climate,     // Thermostat
        "0000008A-0000-1000-8000-0026BB765291": .temperature, // Temperature Sensor
        "00000082-0000-1000-8000-0026BB765291": .humidity,    // Humidity Sensor
        "00000045-0000-1000-8000-0026BB765291": .lock,        // Lock Mechanism
    ]

    public static func kind(ofService type: String) -> Kind? { serviceKinds[type.uppercased()] }

    /// One service of one accessory, with its characteristic values keyed by
    /// `HomeKitMapper.characteristicNames`.
    public struct Item {
        public var id: String
        public var name: String
        public var room: String
        public var kind: Kind
        public var values: [String: Any]
        public var online: Bool
        /// For climate: whether the service is a thermostat (else a heater cooler).
        public var thermostat: Bool

        public init(id: String, name: String, room: String, kind: Kind, values: [String: Any],
                    online: Bool = true, thermostat: Bool = false) {
            self.id = id
            self.name = name
            self.room = room
            self.kind = kind
            self.values = values
            self.online = online
            self.thermostat = thermostat
        }
    }

    // MARK: - Locks

    /// HomeKit's lock state (0 unsecured, 1 secured, 2 jammed, 3 unknown) in the dashboard's words.
    public static func lockState(_ value: Any?) -> String {
        let n: Int?
        if let v = value as? Int { n = v } else if let v = value as? NSNumber { n = v.intValue } else { n = nil }
        switch n {
        case 0: return "unlocked"
        case 1: return "locked"
        case 2: return "jammed"
        default: return "unknown"
        }
    }

    /// The characteristic write that locks or unlocks.
    public static func lockWrite(locked: Bool) -> (String, Any) { ("lockTarget", locked ? 1 : 0) }

    // MARK: - Snapshot

    /// What the web dashboard draws. `roomOrder` is the Home app's order of rooms; rooms without
    /// anything to show are left out. Scenes are the home's action sets.
    public static func snapshot(home: String, items: [Item], roomOrder: [String],
                                scenes: [(id: String, name: String)]) -> [String: Any] {
        var byRoom: [String: [Item]] = [:]
        for item in items where item.kind != .lock { byRoom[item.room, default: []].append(item) }
        let names = roomOrder.filter { byRoom[$0] != nil } + byRoom.keys.filter { !roomOrder.contains($0) }.sorted()

        let rooms: [[String: Any]] = names.map { name in
            let list = byRoom[name] ?? []
            var room: [String: Any] = ["id": name, "name": name]
            room["lights"] = list.filter { $0.kind == .light || $0.kind == .outlet }
                .sorted { $0.name < $1.name }
                .map { item -> [String: Any] in
                    let state = HomeKitMapper.lightState(item.values)
                    var out: [String: Any] = ["id": item.id, "name": item.name, "outlet": item.kind == .outlet,
                                              "on": state["on"] as? Bool ?? false, "online": item.online]
                    if item.kind == .light, let b = state["brightness"] as? Double { out["brightness"] = b }
                    return out
                }
            let climate = list.first { $0.kind == .climate }
            if let climate {
                let state = HomeKitMapper.acState(climate.values, kind: climate.thermostat ? .thermostat : .heaterCooler)
                var c: [String: Any] = ["id": climate.id, "name": climate.name, "online": climate.online]
                for key in ["on", "mode", "target"] { if let v = state[key] { c[key] = v } }
                room["climate"] = c
            }
            // A thermostat's own reading wins over a separate sensor's (Tado's sits where people are).
            let temperatures = ([climate].compactMap { $0 } + list.filter { $0.kind == .temperature })
                .compactMap { $0.values.double("currentTemperature") }
            if let t = temperatures.first { room["temperature"] = (t * 10).rounded() / 10 }
            let humidities = ([climate].compactMap { $0 } + list.filter { $0.kind == .humidity || $0.kind == .temperature })
                .compactMap { $0.values.double("currentHumidity") }
            if let h = humidities.first { room["humidity"] = h.rounded() }
            return room
        }

        let locks: [[String: Any]] = items.filter { $0.kind == .lock }.sorted { $0.name < $1.name }.map {
            ["id": $0.id, "name": $0.name, "room": $0.room, "online": $0.online,
             "state": lockState($0.values["lockCurrent"])]
        }
        return ["home": home, "rooms": rooms, "locks": locks,
                "scenes": scenes.map { ["id": $0.id, "name": $0.name] }]
    }
}
