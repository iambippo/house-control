import CoreGraphics
import EventKit
import Foundation
import HouseCore

/// The calendars and reminders the wall dashboard shows, from the iPad's own accounts (EventKit).
/// Only what this device's iCloud account sees is there: another person's lists appear once
/// they are shared with it.
///
/// Who is looking decides what is hidden, not what is shown: a calendar or list whose name holds
/// another person's name ("Christa", "Christa privat") is left out while someone else is chosen;
/// everything else, shared family calendars included, stays.
@MainActor
final class CalendarService {
    private let store = EKEventStore()

    var hasEvents: Bool { EKEventStore.authorizationStatus(for: .event) == .fullAccess }
    var hasReminders: Bool { EKEventStore.authorizationStatus(for: .reminder) == .fullAccess }

    /// Asks for access the first time (the system's prompts); afterwards answers at once.
    func requestAccess() async -> [String: Bool] {
        if EKEventStore.authorizationStatus(for: .event) == .notDetermined {
            _ = try? await store.requestFullAccessToEvents()
        }
        if EKEventStore.authorizationStatus(for: .reminder) == .notDetermined {
            _ = try? await store.requestFullAccessToReminders()
        }
        return ["events": hasEvents, "reminders": hasReminders]
    }

    private static func hidden(_ title: String, others: [String]) -> Bool {
        others.contains { !$0.isEmpty && title.localizedCaseInsensitiveContains($0) }
    }

    /// The names of the calendars (or reminder lists) this iPad can see, so the dashboard can
    /// offer to show or hide each one, even one with nothing in it.
    func calendarNames(hiding others: [String]) -> [String] {
        hasEvents ? names(.event, hiding: others) : []
    }
    func listNames(hiding others: [String]) -> [String] {
        hasReminders ? names(.reminder, hiding: others) : []
    }
    private func names(_ type: EKEntityType, hiding others: [String]) -> [String] {
        store.calendars(for: type).map(\.title).filter { !Self.hidden($0, others: others) }
    }

    /// The next events, from now until 30 days ahead, earliest first.
    func events(hiding others: [String]) -> [[String: Any]] {
        guard hasEvents else { return [] }
        let calendars = store.calendars(for: .event).filter { !Self.hidden($0.title, others: others) }
        guard !calendars.isEmpty else { return [] }
        let now = Date()
        let calendar = Calendar.current
        let end = calendar.date(byAdding: .day, value: 30, to: calendar.startOfDay(for: now)) ?? now.addingTimeInterval(2_592_000)
        let predicate = store.predicateForEvents(withStart: now, end: end, calendars: calendars)
        // Up to 30 per calendar: a busy calendar must not push the family calendar's events out.
        var perCalendar: [String: Int] = [:]
        return store.events(matching: predicate)
            .sorted { $0.startDate < $1.startDate }
            .filter { event in
                let id = event.calendar.calendarIdentifier
                perCalendar[id, default: 0] += 1
                return perCalendar[id]! <= 30
            }
            .map { event in
                [
                    "id": event.eventIdentifier ?? UUID().uuidString,
                    "title": event.title ?? "",
                    "start": event.startDate.timeIntervalSince1970 * 1000,
                    "end": event.endDate.timeIntervalSince1970 * 1000,
                    "allDay": event.isAllDay,
                    "calendar": event.calendar.title,
                    "color": Self.hex(event.calendar.cgColor) ?? "",
                ]
            }
    }

    /// Open reminders, in the order EventKit returns them, not sorted by due date. EventKit hands
    /// out sub-items as plain reminders of the same list and says nothing about which reminder
    /// they belong to.
    func reminders(hiding others: [String]) async -> [[String: Any]] {
        guard hasReminders else { return [] }
        let lists = store.calendars(for: .reminder).filter { !Self.hidden($0.title, others: others) }
        guard !lists.isEmpty else { return [] }
        let predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: lists)
        let found: [EKReminder] = await withCheckedContinuation { continuation in
            store.fetchReminders(matching: predicate) { continuation.resume(returning: $0 ?? []) }
        }
        // Up to 150 per list: a few long lists must not push the other lists' items out.
        var perList: [String: Int] = [:]
        return found
            .filter { reminder in
                let id = reminder.calendar.calendarIdentifier
                perList[id, default: 0] += 1
                return perList[id]! <= 150
            }
            .map { reminder in
                var out: [String: Any] = [
                    "id": reminder.calendarItemIdentifier,
                    "title": reminder.title ?? "",
                    "list": reminder.calendar.title,
                    "color": Self.hex(reminder.calendar.cgColor) ?? "",
                ]
                if let due = reminder.dueDateComponents?.date { out["due"] = due.timeIntervalSince1970 * 1000 }
                return out
            }
    }

    /// Ticks a reminder off (or back on).
    func setCompleted(id: String, done: Bool) throws {
        guard let reminder = store.calendarItem(withIdentifier: id) as? EKReminder else { return }
        reminder.isCompleted = done
        try store.save(reminder, commit: true)
    }

    private static func hex(_ color: CGColor?) -> String? {
        guard let c = color?.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil),
              let parts = c.components, parts.count >= 3 else { return nil }
        return ColorMath.hex(r: Double(parts[0]), g: Double(parts[1]), b: Double(parts[2]))
    }
}

