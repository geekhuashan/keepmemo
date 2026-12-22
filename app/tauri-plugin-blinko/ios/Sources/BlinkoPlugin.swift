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
