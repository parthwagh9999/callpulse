# CallPulse — Zero-Login Meeting Countdown & Smart Join

> Counts down to your next meeting right on Chrome's toolbar and opens Meet/Zoom/Teams in 1 click—with zero OAuth login.

**Manifest V3 (`v1.0.0`)** · Local-First · Zero Login · Zero Tracking

![CallPulse Preview](docs/preview.png)

## Overview
Toolbar countdown to your next meeting with 1-click call join and auto-mute—zero OAuth login. Built using `Toolbar Action Popup, Background Service Worker` with `chrome.storage.local` persistence and zero external dependencies.

## Features
- Zero-login local `.ics` calendar feed parser (with `RRULE` DAILY/WEEKLY/MONTHLY expansion, `TZID` & all-day dates) + manual meeting entry with duration picker
- Live toolbar countdown badge shifting Cobalt -> Amber -> Coral + clickable join notifications
- 1-click Smart Join with Auto-Mute of other Chrome audio tabs
- Longest Deep-Work Free-Block calculator for today
- Auto-saving pre-call prep notes, customizable 'Running late' message, and Clear/Restore controls

## Reset & Data Controls
Dedicated recovery and reset actions are built into the UI so you can clear state cleanly at any point:

- `Clear`
- `Restore Dismissed`
- `Clear All`
- `Clear ICS`

## Permissions & Privacy
**Permissions declared in `manifest.json`:** `storage, alarms, notifications, tabs`

- **`storage`**: Persists user preferences, rules, and local data inside `chrome.storage` without external servers.
- **`alarms`**: Schedules periodic background timers and non-blocking reminders cleanly under Manifest V3.
- **`notifications`**: Displays local desktop reminder notifications with interactive action buttons.
- **`tabs`**: Reads/manages open browser tabs, URLs, or titles only when performing user-initiated tab actions.

- **Host access (`<all_urls>`)**: Used solely for local DOM integration without sending page data off-device.

All data stays inside your browser profile. See [PRIVACY.md](PRIVACY.md).

## Install Locally (Developer Mode)
1. Clone or download this repository:
   ```bash
   git clone https://github.com/parthwagh9999/callpulse.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the cloned `callpulse` folder.

## Project Structure
```text
callpulse/
.gitignore
LICENSE.md
PRIVACY.md
README.md
background.js
manifest.json
docs/
  preview.png
icons/
  icon128.png
  icon16.png
  icon48.png
popup/
  popup.css
  popup.html
  popup.js
```

## License
Source-Available for **Personal, Non-Commercial Use Only**. See [LICENSE.md](LICENSE.md).
