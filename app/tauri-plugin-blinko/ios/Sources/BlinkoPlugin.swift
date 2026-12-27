// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

import SwiftRs
import Tauri
import UIKit
import WebKit

struct SetColorArgs: Decodable {
  let hex: String
}

final class BlinkoPlugin: Plugin {
  private var firstNavigation: NSKeyValueObservation?

  // UIKit dismisses the storyboard before WKWebView has a document to draw.
  // Keep only the mark in that gap. Never obscure or intercept the page.
  override func load(webview: WKWebView) {
    guard firstNavigation == nil, webview.estimatedProgress < 1,
          let image = UIImage(named: "LaunchMark") else { return }

    let mark = UIImageView(image: image)
    mark.frame = CGRect(x: webview.bounds.midX - 32, y: webview.bounds.midY - 32,
                        width: 64, height: 64)
    mark.autoresizingMask = [.flexibleLeftMargin, .flexibleRightMargin,
                             .flexibleTopMargin, .flexibleBottomMargin]
    mark.isUserInteractionEnabled = false
    mark.isAccessibilityElement = false
    webview.addSubview(mark)

    let finish = { [weak self, weak mark] in
      guard let mark = mark else { return }
      mark.removeFromSuperview()
      self?.firstNavigation = nil
    }
    firstNavigation = webview.observe(\.isLoading, options: [.new]) { view, _ in
      guard !view.isLoading else { return }
      // Navigation can finish while WebKit is still displaying a blank surface.
      // Wait for a render opportunity in the page, without blocking input or JS.
      if #available(iOS 14.0, *) {
        view.callAsyncJavaScript("""
          const image = document.querySelector('#keepmemo-launch img');
          if (image) await image.decode().catch(() => {});
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          """, arguments: [:], in: nil, in: .defaultClient) { _ in finish() }
      } else {
        finish()
      }
    }
    // A cancelled navigation might never deliver a completion notification.
    DispatchQueue.main.asyncAfter(deadline: .now() + 5, execute: finish)
  }

  @objc public func setcolor(_ invoke: Invoke) throws {
    do {
      let args = try invoke.parseArgs(SetColorArgs.self)
      guard let color = UIColor(hex: args.hex) else {
        invoke.reject("Invalid color: \(args.hex)")
        return
      }

      let isLightColor = color.isLight
      let finalColor = isLightColor ? UIColor.white : UIColor.black
      let useLightAppearance = isLightColor

      DispatchQueue.main.async {
        guard let window = self.manager.viewController?.view.window else {
          invoke.resolve()
          return
        }

        window.backgroundColor = finalColor
        if #available(iOS 13.0, *) {
          window.overrideUserInterfaceStyle = isLightColor ? .light : .dark
        }

        let controller = self.manager.viewController
        controller?.setNeedsStatusBarAppearanceUpdate()
        controller?.setNeedsUpdateOfHomeIndicatorAutoHidden()

        if #available(iOS 13.0, *) {
          controller?.overrideUserInterfaceStyle = useLightAppearance ? .light : .dark
        }

        invoke.resolve()
      }
    } catch {
      invoke.reject(error.localizedDescription)
    }
  }

  @objc public func openAppSettings(_ invoke: Invoke) {
    guard let url = URL(string: UIApplication.openSettingsURLString) else {
      invoke.reject("Unable to open application settings")
      return
    }

    DispatchQueue.main.async {
      UIApplication.shared.open(url, options: [:]) { success in
        if success {
          invoke.resolve()
        } else {
          invoke.reject("Unable to open application settings")
        }
      }
    }
  }
}

@_cdecl("init_plugin_blinko")
func initPlugin() -> Plugin {
  return BlinkoPlugin()
}

private extension UIColor {
  convenience init?(hex: String) {
    let normalized = hex.trimmingCharacters(in: .whitespacesAndNewlines)
      .replacingOccurrences(of: "#", with: "")

    guard normalized.count == 6, let value = UInt64(normalized, radix: 16) else {
      return nil
    }

    self.init(
      red: CGFloat((value >> 16) & 0xff) / 255,
      green: CGFloat((value >> 8) & 0xff) / 255,
      blue: CGFloat(value & 0xff) / 255,
      alpha: 1
    )
  }

  var isLight: Bool {
    var red: CGFloat = 0
    var green: CGFloat = 0
    var blue: CGFloat = 0
    var alpha: CGFloat = 0

    guard getRed(&red, green: &green, blue: &blue, alpha: &alpha) else {
      return true
    }

    return (0.299 * red + 0.587 * green + 0.114 * blue) > 0.5
  }
}
