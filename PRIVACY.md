# Privacy

SysRadio does not collect, store or send personal data to the SysRadio project. There is no
account, no analytics, no tracking and no advertising.

This notice covers the SysRadio app. The website sysradio.org has its own
[privacy notice](https://sysradio.org/privacy/).

SysRadio saves your favorite stations, liked songs, station and song history and settings
in the app data folder on your device. Android can also back up this data (see below).
Uninstalling SysRadio and deleting that folder removes it. Station logos that SysRadio has
downloaded are kept in its cache folder on your device (up to 20 MB) so they show up faster
next time. After 30 days a saved logo is no longer used and is downloaded again; the oldest logos
are deleted when the cache is full. The cache is not part of the Android backup.

Song history saves the last 100 titles reported by stations, along with the station's name,
its directory ID and logo address, and the time. SysRadio uses the ID only to play that
station again from the list. You can turn off new entries in Settings. Clearing song history leaves
your liked songs and station history intact.

## Android backup

On Android, SysRadio allows Android's own backup (Auto Backup) for exactly one file: the one
that holds your favorites, liked songs, history and settings (`sysradio.json`). Logs and caches are
excluded. If backup is turned on in your device's settings, Android copies this file to the
backup of your Google account and restores it when you reinstall SysRadio or move to a new
device; with device-to-device transfer, the file goes directly to the new device. The backup is
handled by Android and your Google account, not by the SysRadio project, which cannot read it.
To stop it, turn off backup in the Android settings. Devices without Google services, such as
Fire TV, may not back up at all.

## Connections SysRadio makes

To work, SysRadio connects to these services. As with any internet connection, they can see
your IP address.

| Service                                                                  | When                                                                 | What is sent                                                                                                      |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [radio-browser.info](https://www.radio-browser.info) (station directory) | when you search, open filters or start SysRadio with favorites       | your search terms and filters; the IDs of stations you start, which the directory counts to rank popular stations |
| The radio stations themselves                                            | when you play a station                                              | a normal request for the stream and the station's logo                                                            |
| GitHub (`github.com`, `api.github.com`)                                  | on start and every six hours, and when you click "Check for updates" | a request for the latest version (the release's `latest.json`); when you update, the download                     |
| Stream addresses you add yourself                                        | when you add or play them                                            | a normal request for the stream                                                                                   |

When you choose Spotify, Apple Music or YouTube in the song search dialog, SysRadio opens
a search on that service with the full title supplied by the station. Listening to a song
or liking it does not contact those services.

Automatic update checks can be turned off under Settings ("Check for updates automatically").
The check is the same on every system. Where SysRadio does not install updates itself (deb and
rpm packages, Android, iPhone), it only reads the version number and shows a notice; **View**
opens the release page in your browser.

Apart from the Android backup described above, the Linux, Android and iPhone versions make no
other connections than these.

The privacy policies of these services apply to them, not this document.

## Amazon Appstore version

If you install SysRadio from the [Amazon Appstore](https://www.amazon.com/dp/B0HWKDCZ9X), Amazon adds its own code to
the app. When SysRadio starts, that code talks to the Appstore app on your device and sends usage data to
Amazon; Amazon's privacy notice applies to it, not this document. The Appstore version does
not check GitHub for updates: updates come through the Appstore. All other connections are
the ones listed above.

## Logs

SysRadio writes a local log file for troubleshooting (on Windows in
`%LOCALAPPDATA%\de.syssteve.sysradio\logs`, on macOS in `~/Library/Logs/de.syssteve.sysradio`,
on Linux in `~/.local/share/de.syssteve.sysradio/logs`; on Android and iPhone inside the app's
private storage). It stays on your device and is never sent anywhere, and it is not part of the
Android backup.

## Contact

Questions: open an [issue](https://github.com/SysSteve/sysradio/issues).
