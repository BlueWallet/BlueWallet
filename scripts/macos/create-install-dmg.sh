#!/bin/bash
set -euo pipefail

staging=$1
output=$2
volume_name=$3
script_dir=$(cd "$(dirname "$0")" && pwd)
project_root=$(cd "$script_dir/../.." && pwd)
icon_source="$project_root/ios/BlueWallet/Images.xcassets/AppIcon.appiconset"
work=$(mktemp -d "${TMPDIR:-/tmp}/bluewallet-dmg.XXXXXX")
rw_dmg="$work/bluewallet-rw.dmg"
mount=""
cleanup() {
  if [ -n "$mount" ]; then
    hdiutil detach "$mount" -quiet -force || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

mkdir -p "$staging/.background" "$work/BlueWallet.iconset"
swift "$script_dir/dmg-background.swift" "$staging/.background/background.png" "$project_root/img"
# Some AppIcon members contain ICNS data despite their PNG extensions.
for icon in "$icon_source"/icon_*.png; do
  sips -s format png "$icon" --out "$work/BlueWallet.iconset/${icon##*/}" >/dev/null
done
iconutil -c icns "$work/BlueWallet.iconset" -o "$staging/.VolumeIcon.icns"

hdiutil create -quiet -volname "$volume_name" -srcfolder "$staging" -format UDRW -fs HFS+ "$rw_dmg"
# Finder normally opens read-only DMGs on mount; bless -openfolder no longer
# works on current macOS versions. This writable staging mount stays hidden.
# DiskImages creates the mount point under /Volumes for the runner.
hdiutil attach -nobrowse -plist "$rw_dmg" > "$work/attach.plist"
mount=$(plutil -convert json -o - "$work/attach.plist" | /usr/bin/ruby -rjson -e '
  entities = JSON.parse(STDIN.read).fetch("system-entities")
  volume = entities.find { |entity| entity.key?("mount-point") }
  abort "Disk image did not mount" unless volume
  puts volume.fetch("mount-point")
')
sleep 5
# Hide the volume icon resource in Finder.
SetFile -a V "$mount/.VolumeIcon.icns"

osascript - "$mount" <<'APPLESCRIPT'
on run argv
  set volumePath to item 1 of argv
  tell application "Finder"
    set volumeFolder to POSIX file volumePath as alias
    set installWindow to missing value
    repeat 5 times
      try
        open volumeFolder
        delay 2
        set installWindow to container window of volumeFolder
        exit repeat
      on error errorMessage number errorNumber
        if errorNumber is not -1728 then error errorMessage number errorNumber
        delay 2
      end try
    end repeat
    if installWindow is missing value then error "Finder did not open the DMG window"
    set current view of installWindow to icon view
    set toolbar visible of installWindow to false
    set statusbar visible of installWindow to false
    set bounds of installWindow to {100, 100, 740, 500}
    set viewOptions to icon view options of installWindow
    set arrangement of viewOptions to not arranged
    set icon size of viewOptions to 96
    set text size of viewOptions to 14
    set background picture of viewOptions to file ".background:background.png" of volumeFolder
    set position of item "BlueWallet.app" of volumeFolder to {106, 198}
    set position of item "Applications" of volumeFolder to {277, 198}
    update volumeFolder without registering applications
    delay 2
    close installWindow
  end tell
end run
APPLESCRIPT
# Finder may update volume metadata while saving its view settings.
SetFile -a C "$mount"
sync
detached=false
for attempt in 1 2 3 4 5; do
  if hdiutil detach -quiet "$mount"; then
    detached=true
    break
  fi
  sleep 3
done
if [ "$detached" != true ]; then
  echo "Could not detach the DMG volume after five attempts" >&2
  exit 1
fi
mount=""
hdiutil convert -quiet "$rw_dmg" -format UDZO -o "$output"
