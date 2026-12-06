import CryptoKit
import Foundation

/// My Porsche, read through the API the Porsche app itself uses. Porsche offers no public API:
/// this one is unofficial and can change or stop working at any time. The client ids, the
/// sign-in flow and the shapes of the answers follow pyporscheconnectapi
/// (github.com/CJNE/pyporscheconnectapi, MIT License, Copyright (c) 2020 Johan Isacsson).
///
/// Signing in happens on Porsche's own page (a web view): the app never sees the password,
/// only the code Porsche hands back, which it trades for tokens kept in the Keychain.
public enum PorscheConnect {
    public static let authorizeURL = URL(string: "https://identity.porsche.com/authorize")!
    public static let tokenURL = URL(string: "https://identity.porsche.com/oauth/token")!
    /// Where Porsche's sign-in page sends the browser once it is done; the web view stops there.
    public static let redirectURI = "https://security.porsche.com/auth/en-GB/app/callback"
    static let audience = "https://api.porsche.com"
    static let clientID = "XhygisuebbrqQ80byOuU5VncxLIm8E6H"
    static let xClientID = "41843fb4-691d-4970-85c7-2673e8ecef40"
    static let userAgent = "de.porsche.one/21.26.46-row+195601 (android)"
    static let apiBase = "https://api.ppa.porsche.com/app"
    static let scope = ["openid", "profile", "email", "offline_access", "mbb", "ssodb", "badge", "vin", "dealers",
                        "cars", "charging", "manageCharging", "plugAndCharge", "climatisation", "manageClimatisation",
                        "pid:user_profile.porscheid:read", "pid:user_profile.name:read",
                        "pid:user_profile.vehicles:read", "pid:user_profile.dealers:read",
                        "pid:user_profile.emails:read", "pid:user_profile.phones:read",
                        "pid:user_profile.addresses:read", "pid:user_profile.birthdate:read",
                        "pid:user_profile.locale:read", "pid:user_profile.legal:read"].joined(separator: " ")
    /// What the dashboard shows of a car.
    static let measurements = ["BATTERY_LEVEL", "E_RANGE", "RANGE", "FUEL_LEVEL", "CHARGING_SUMMARY",
                               "CHARGING_RATE", "LOCK_STATE_VEHICLE", "MILEAGE"]

    // MARK: Sign-in

    /// One sign-in attempt: the secret the token request proves it started (PKCE, S256) and
    /// the state the answer has to carry back.
    public struct Login: Equatable, Identifiable {
        public let verifier: String
        public let state: String
        public var id: String { state }

        public init(verifier: String = PorscheConnect.random(48), state: String = PorscheConnect.random(16)) {
            self.verifier = verifier
            self.state = state
        }

        public var challenge: String {
            PorscheConnect.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        }

        /// Porsche's sign-in page for this attempt.
        public var url: URL {
            var parts = URLComponents(url: PorscheConnect.authorizeURL, resolvingAgainstBaseURL: false)!
            parts.queryItems = [
                URLQueryItem(name: "response_type", value: "code"),
                URLQueryItem(name: "client_id", value: PorscheConnect.clientID),
                URLQueryItem(name: "redirect_uri", value: PorscheConnect.redirectURI),
                URLQueryItem(name: "audience", value: PorscheConnect.audience),
                URLQueryItem(name: "scope", value: PorscheConnect.scope),
                URLQueryItem(name: "code_challenge", value: challenge),
                URLQueryItem(name: "code_challenge_method", value: "S256"),
                URLQueryItem(name: "state", value: state),
            ]
            return parts.url!
        }

        /// The code in the page Porsche sends the browser to at the end; nil for any other page,
        /// or for an answer to another attempt.
        public func code(from url: URL) -> String? {
            guard url.absoluteString.hasPrefix(PorscheConnect.redirectURI),
                  let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
                  items.first(where: { $0.name == "state" })?.value == state else { return nil }
            return items.first(where: { $0.name == "code" })?.value
        }
    }

    public struct Token: Codable, Equatable {
        public var access: String
        public var refresh: String?
        public var expires: Date

        /// Still good for at least another minute.
        public func isFresh(at now: Date = Date()) -> Bool { expires.timeIntervalSince(now) > 60 }
    }

    public enum Failure: LocalizedError, Equatable {
        case signedOut
        case rejected(Int)
        case unreadable

        public var errorDescription: String? {
            switch self {
            case .signedOut: return "Not signed in to My Porsche"
            case .rejected(let status): return "My Porsche answered \(status)"
            case .unreadable: return "My Porsche sent an answer this app cannot read"
            }
        }
    }

    static func tokenRequest(_ form: [(String, String)]) -> URLRequest {
        var request = URLRequest(url: tokenURL)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue(xClientID, forHTTPHeaderField: "X-Client-ID")
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        request.httpBody = Data(form.map { "\($0)=\($1.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }
            .joined(separator: "&").utf8)
        return request
    }

    public static func codeRequest(code: String, login: Login) -> URLRequest {
        tokenRequest([("client_id", clientID), ("grant_type", "authorization_code"), ("code", code),
                      ("redirect_uri", redirectURI), ("code_verifier", login.verifier)])
    }

    public static func refreshRequest(_ refresh: String) -> URLRequest {
        tokenRequest([("grant_type", "refresh_token"), ("refresh_token", refresh), ("client_id", clientID)])
    }

    /// The tokens in an answer of the token endpoint. A refresh answer may leave out the
    /// refresh token: then the old one stays.
    public static func token(from data: Data, keeping refresh: String? = nil, now: Date = Date()) throws -> Token {
        guard let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let access = json["access_token"] as? String else { throw Failure.unreadable }
        let seconds = (json["expires_in"] as? NSNumber)?.doubleValue ?? 3600
        return Token(access: access, refresh: json["refresh_token"] as? String ?? refresh,
                     expires: now.addingTimeInterval(seconds))
    }

    static func apiRequest(_ path: String, token: Token) -> URLRequest {
        var request = URLRequest(url: URL(string: apiBase + path)!)
        request.setValue("Bearer \(token.access)", forHTTPHeaderField: "Authorization")
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue(xClientID, forHTTPHeaderField: "X-Client-ID")
        return request
    }

    static func statusPath(vin: String) -> String {
        let vin = vin.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? vin
        return "/connect/v1/vehicles/\(vin)?" + measurements.map { "mf=\($0)" }.joined(separator: "&")
    }

    // MARK: Reading a car

    /// One car's status for the dashboard, from `GET /connect/v1/vehicles/{vin}`: name, battery
    /// (or fuel) in percent, range in km, charging and locked. Measurements the car does not
    /// report (or has switched off) are left out.
    public static func car(_ json: [String: Any]) -> [String: Any] {
        var values: [String: [String: Any]] = [:]
        for measurement in json["measurements"] as? [[String: Any]] ?? [] {
            guard let key = measurement["key"] as? String,
                  (measurement["status"] as? [String: Any])?["isEnabled"] as? Bool ?? false,
                  let value = measurement["value"] as? [String: Any] else { continue }
            values[key] = value
        }
        func number(_ key: String, _ field: String) -> Double? { (values[key]?[field] as? NSNumber)?.doubleValue }

        var car: [String: Any] = [:]
        car["vin"] = json["vin"] as? String ?? ""
        let custom = (json["customName"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        car["name"] = custom ?? json["modelName"] as? String ?? "Porsche"
        if let engine = (json["modelType"] as? [String: Any])?["engine"] as? String { car["engine"] = engine }
        if let battery = number("BATTERY_LEVEL", "percent") { car["battery"] = Int(battery.rounded()) }
        if let fuel = number("FUEL_LEVEL", "percent") { car["fuel"] = Int(fuel.rounded()) }
        if let range = number("E_RANGE", "kilometers") ?? number("RANGE", "kilometers") { car["range"] = Int(range.rounded()) }
        if let mileage = number("MILEAGE", "kilometers") { car["mileage"] = Int(mileage.rounded()) }
        if let locked = values["LOCK_STATE_VEHICLE"]?["isLocked"] as? Bool { car["locked"] = locked }
        if let power = number("CHARGING_RATE", "chargingPower") {
            car["charging"] = power > 0
            if power > 0 { car["power"] = power }
        }
        if let target = number("CHARGING_SUMMARY", "targetSoC") ?? number("CHARGING_SUMMARY", "minSoC") {
            car["target"] = Int(target.rounded())
        }
        return car
    }

    // MARK: Helpers

    public static func random(_ bytes: Int) -> String {
        var data = Data(count: bytes)
        for i in data.indices { data[i] = UInt8.random(in: .min ... .max) }
        return base64URL(data)
    }

    static func base64URL(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}

/// The signed-in My Porsche account: keeps its tokens in `store`, refreshes them, reads the cars.
public final class PorscheService: @unchecked Sendable {
    private let store: SecretStore
    private let session: URLSession
    private let lock = NSLock()

    public init(store: SecretStore, session: URLSession = .shared) {
        self.store = store
        self.session = session
    }

    public var isSignedIn: Bool { savedToken() != nil }

    private func savedToken() -> PorscheConnect.Token? {
        lock.withLock { store.read().flatMap { try? JSONDecoder().decode(PorscheConnect.Token.self, from: $0) } }
    }

    private func save(_ token: PorscheConnect.Token?) {
        lock.withLock { store.write(token.flatMap { try? JSONEncoder().encode($0) }) }
    }

    public func signOut() { save(nil) }

    /// Trades the code from the sign-in page for tokens.
    public func finishLogin(code: String, login: PorscheConnect.Login) async throws {
        let (data, response) = try await session.data(for: PorscheConnect.codeRequest(code: code, login: login))
        try Self.check(response)
        save(try PorscheConnect.token(from: data))
    }

    private func validToken() async throws -> PorscheConnect.Token {
        guard let token = savedToken() else { throw PorscheConnect.Failure.signedOut }
        if token.isFresh() { return token }
        guard let refresh = token.refresh else { save(nil); throw PorscheConnect.Failure.signedOut }
        let (data, response) = try await session.data(for: PorscheConnect.refreshRequest(refresh))
        if let status = (response as? HTTPURLResponse)?.statusCode, status == 400 || status == 401 || status == 403 {
            // The refresh token ran out: Porsche wants a new sign-in.
            save(nil)
            throw PorscheConnect.Failure.signedOut
        }
        try Self.check(response)
        let fresh = try PorscheConnect.token(from: data, keeping: refresh)
        save(fresh)
        return fresh
    }

    private func get(_ path: String) async throws -> Any {
        let token = try await validToken()
        let (data, response) = try await session.data(for: PorscheConnect.apiRequest(path, token: token))
        if (response as? HTTPURLResponse)?.statusCode == 401 { save(nil); throw PorscheConnect.Failure.signedOut }
        try Self.check(response)
        guard let json = try? JSONSerialization.jsonObject(with: data) else { throw PorscheConnect.Failure.unreadable }
        return json
    }

    /// Every car of the account, as `PorscheConnect.car` reads it.
    public func cars() async throws -> [[String: Any]] {
        guard let list = try await get("/connect/v1/vehicles") as? [[String: Any]] else { throw PorscheConnect.Failure.unreadable }
        var cars: [[String: Any]] = []
        for vehicle in list {
            guard let vin = vehicle["vin"] as? String else { continue }
            var status = try await get(PorscheConnect.statusPath(vin: vin)) as? [String: Any] ?? [:]
            // The list knows the names; the status call may not repeat them.
            for key in ["vin", "modelName", "customName", "modelType"] where status[key] == nil { status[key] = vehicle[key] }
            cars.append(PorscheConnect.car(status))
        }
        return cars
    }

    private static func check(_ response: URLResponse) throws {
        guard let status = (response as? HTTPURLResponse)?.statusCode else { throw PorscheConnect.Failure.unreadable }
        guard (200..<300).contains(status) else { throw PorscheConnect.Failure.rejected(status) }
    }
}
