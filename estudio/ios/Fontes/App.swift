import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = Estudio()
        window?.makeKeyAndVisible()
        return true
    }
}

/// Entrega os arquivos do pacote do app. Nada vem da internet.
final class Pacote: NSObject, WKURLSchemeHandler {
    private let raiz = Bundle.main.bundleURL.appendingPathComponent("www").standardizedFileURL
    private let tipos = ["html": "text/html", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml",
                         "png": "image/png", "woff2": "font/woff2", "webmanifest": "application/json"]

    func webView(_ w: WKWebView, start tarefa: WKURLSchemeTask) {
        guard let url = tarefa.request.url else { return }
        let nome = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
        let arquivo = raiz.appendingPathComponent(nome).standardizedFileURL
        guard arquivo.path.hasPrefix(raiz.path + "/"), let dados = try? Data(contentsOf: arquivo) else {
            tarefa.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: nil, headerFields: nil)!)
            tarefa.didFinish()
            return
        }
        let tipo = tipos[arquivo.pathExtension] ?? "application/octet-stream"
        tarefa.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: [
            "Content-Type": tipo, "Content-Length": String(dados.count), "Cache-Control": "no-cache",
        ])!)
        tarefa.didReceive(dados)
        tarefa.didFinish()
    }

    func webView(_ w: WKWebView, stop tarefa: WKURLSchemeTask) {}
}

final class Estudio: UIViewController, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    private var web: WKWebView!
    private var saidas: [String: URL] = [:]
    private let inicio = URL(string: "caixote://app/index.html")!

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    // Evita que um gesto na borda feche o app no meio de um arraste.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { [.bottom, .left, .right] }

    override func viewDidLoad() {
        super.viewDidLoad()
        let fundo = UIColor(red: 0.04, green: 0.149, blue: 0.169, alpha: 1)
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Pacote(), forURLScheme: "caixote")
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "caixote")
        web = WKWebView(frame: view.bounds, configuration: c)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = fundo
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.uiDelegate = self
        web.navigationDelegate = self
        #if DEBUG
        web.isInspectable = true
        #endif
        view.backgroundColor = fundo
        view.addSubview(web)
        web.load(URLRequest(url: inicio))
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        UIApplication.shared.isIdleTimerDisabled = true
    }

    // O iOS já pergunta ao usuário uma vez; esta resposta evita uma segunda pergunta repetida.
    func webView(_ w: WKWebView, requestMediaCapturePermissionFor origem: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origem.protocol == "caixote" && type == .microphone ? .grant : .deny)
    }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(["caixote", "blob", "about"].contains(a.request.url?.scheme ?? "") ? .allow : .cancel)
    }

    // Se o iOS encerrar o processo por falta de memória, reabre com o projeto salvo.
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
        w.load(URLRequest(url: inicio))
    }

    #if DEBUG
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
        guard ProcessInfo.processInfo.arguments.contains("--autoteste"),
              let js = Bundle.main.url(forResource: "autoteste", withExtension: "js"),
              let codigo = try? String(contentsOf: js, encoding: .utf8) else { return }
        w.callAsyncJavaScript(codigo, arguments: [:], in: nil, in: .page) { r in
            switch r {
            case .success(let v): print("AUTOTESTE \(v as? String ?? "sem resposta")")
            case .failure(let e): print("AUTOTESTE FALHOU \(e)")
            }
            print("AUTOTESTE FIM")
            fflush(stdout)
        }
    }
    #endif

    // A página manda o arquivo em partes; no fim abre a folha de compartilhar do iOS.
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard m.frameInfo.isMainFrame, let d = m.body as? [String: Any], let passo = d["passo"] as? String, let nome = d["nome"] as? String else {
            return replyHandler(nil, "pedido inválido")
        }
        do {
            switch passo {
            case "parte":
                guard let b = d["dados"] as? String, let dados = Data(base64Encoded: b) else { return replyHandler(nil, "dados inválidos") }
                if d["primeira"] as? Bool == true {
                    let pasta = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                    try FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
                    let url = pasta.appendingPathComponent((nome as NSString).lastPathComponent)
                    try dados.write(to: url)
                    saidas[nome] = url
                } else if let url = saidas[nome] {
                    let f = try FileHandle(forWritingTo: url)
                    defer { try? f.close() }
                    try f.seekToEnd()
                    try f.write(contentsOf: dados)
                }
                replyHandler(true, nil)
            case "envia":
                guard let url = saidas.removeValue(forKey: nome) else { return replyHandler(nil, "arquivo não encontrado") }
                let s = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                s.popoverPresentationController?.sourceView = view
                s.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                s.completionWithItemsHandler = { _, ok, _, _ in
                    try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
                    replyHandler(ok, nil)
                }
                present(s, animated: true)
            default:
                replyHandler(nil, "passo desconhecido")
            }
        } catch {
            replyHandler(nil, error.localizedDescription)
        }
    }
}
