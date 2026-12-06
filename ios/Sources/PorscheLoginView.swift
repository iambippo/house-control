import SwiftUI
import WebKit
import HouseCore

/// Porsche's own sign-in page in a web view. The password stays on Porsche's page; the app
/// only takes the code from the page Porsche sends the browser to at the end.
struct PorscheLoginView: View {
    @Environment(AppModel.self) private var model
    let login: PorscheConnect.Login

    var body: some View {
        NavigationStack {
            PorscheWebView(login: login) { code in model.finishPorscheLogin(code: code, login: login) }
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle("My Porsche")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { model.porscheLogin = nil }
                    }
                }
        }
    }
}

private struct PorscheWebView: UIViewRepresentable {
    let login: PorscheConnect.Login
    let done: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(login: login, done: done) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        // Nothing of the sign-in is kept in the app's own web data.
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.load(URLRequest(url: login.url))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate {
        let login: PorscheConnect.Login
        let done: (String) -> Void
        private var finished = false

        init(login: PorscheConnect.Login, done: @escaping (String) -> Void) {
            self.login = login
            self.done = done
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, url.absoluteString.hasPrefix(PorscheConnect.redirectURI) else {
                decisionHandler(.allow)
                return
            }
            // The end of the sign-in: the page itself is not needed, only its code.
            decisionHandler(.cancel)
            if !finished, let code = login.code(from: url) {
                finished = true
                done(code)
            }
        }
    }
}
