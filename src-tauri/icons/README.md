`icon.png` is the flat directory/web asset (1024×1024, opaque white, full-bleed Frame + KeyArrow), for directory sites such as huarun.win. It is not the packaged app icon.

`icon-desktop.png` is the previous desktop artwork (rounded card, shadow, transparent margin), kept for reference.

`icon.ico` is downscaled from `icon-desktop.png` (16, 24, 32, 48, 64, 256) so that safe margin stays. Do not rebuild `icon.ico`, `icon.icns`, the sized PNGs, or `AppIcon.icon` from `icon.png`.
