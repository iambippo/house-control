import AVKit
import MediaPlayer
import UIKit

/// What the Music app on this iPad is playing, for the dashboard's music tile, and the
/// AirPlay picker that sends it to the HomePods. Apple Home does not let other apps start or
/// control music on a HomePod, so the iPad plays and AirPlay carries it there.
@MainActor
final class MusicService {
    private let player = MPMusicPlayerController.systemMusicPlayer
    private var watching = false
    /// Stays in the window: the AirPlay list is anchored to it.
    private lazy var picker = AVRoutePickerView()
    /// Called when the song or play/pause changes.
    var onChange: (() -> Void)?

    /// Asks once for access to the music library: without it the player does not tell
    /// what is playing.
    func requestAccess() async -> Bool {
        switch MPMediaLibrary.authorizationStatus() {
        case .authorized: return true
        case .notDetermined:
            return await withCheckedContinuation { done in
                MPMediaLibrary.requestAuthorization { done.resume(returning: $0 == .authorized) }
            }
        default: return false
        }
    }

    private func watch() {
        guard !watching else { return }
        watching = true
        player.beginGeneratingPlaybackNotifications()
        for name in [Notification.Name.MPMusicPlayerControllerNowPlayingItemDidChange,
                     .MPMusicPlayerControllerPlaybackStateDidChange] {
            NotificationCenter.default.addObserver(forName: name, object: player, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.onChange?() }
            }
        }
    }

    func nowPlaying() -> [String: Any] {
        watch()
        let item = player.nowPlayingItem
        var out: [String: Any] = ["playing": player.playbackState == .playing]
        if let title = item?.title { out["title"] = title }
        if let artist = item?.artist { out["artist"] = artist }
        // The AirPlay output (a HomePod's name) when the sound goes there.
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
        if let airplay = outputs.first(where: { $0.portType == .airPlay }) { out["output"] = airplay.portName }
        return out
    }

    func command(_ name: String) {
        switch name {
        case "play": player.play()
        case "pause": player.pause()
        case "next": player.skipToNextItem()
        case "previous": player.skipToPreviousItem()
        default: break
        }
    }

    /// Opens the system's AirPlay list. iOS has no call for this: it taps the button of a route
    /// picker that is not on screen. That works today but is not promised by Apple.
    func showOutputs(in window: UIWindow?) {
        guard let window else { return }
        if picker.superview !== window {
            // In the middle of the screen, so the list opens there (a popover on the iPad).
            picker.frame = CGRect(x: window.bounds.midX, y: window.bounds.midY, width: 1, height: 1)
            picker.alpha = 0.01
            window.addSubview(picker)
        }
        picker.subviews.compactMap { $0 as? UIButton }.first?.sendActions(for: .touchUpInside)
    }
}
