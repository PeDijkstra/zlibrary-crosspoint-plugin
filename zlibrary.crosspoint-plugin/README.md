# Z-Library for CrossPoint

Browser-side CrossPoint plugin prototype for searching an account and downloading EPUB files to the reader's SD card.

## Installation

Copy the `zlibrary` folder to one of these locations on the X4 Pro SD card:

- `/.crosspoint/plugins/zlibrary/`
- `/plugins/zlibrary/`
- `/.plugins/zlibrary/`

Enable plugins under **Settings → Connectivity → Plugins**, then open **Home → File Transfer** and use the reader's web interface. Open the **Plugins** page and choose **Z-Library**. The reader needs Wi-Fi access to the configured HTTPS service address.

## Optional local credentials file

To avoid entering credentials in the browser form, copy `credentials.example.json` to `credentials.json` in this plugin folder and fill in `baseUrl`, `email`, and `password` on a computer. The plugin reads it when its page opens. Do not send this file to anyone or include it in a shared plugin archive: the password is stored in plaintext on the SD card. The example contains placeholders only.

## Privacy

The password is sent only to the base address entered by the user. Without `credentials.json`, it is not saved; the session stays in the current browser tab. If you choose to create `credentials.json`, the password is stored in plaintext on the SD card. Keep the card and backups private, or remove that file after use.

## Prototype limitations

- This first version handles EPUB search and download only.
- Search results are returned ten per page; only common languages are offered as a quick filter.
- It uses the service's undocumented API, which can change without notice.
- Sign-in response formats and redirect behavior need to be verified against a real account and the target firmware.
- Download links must be HTTPS. Cookies are sent only to the configured service; they are not sent to a separate file host.
- Use only material you are authorized to download.

## Testing status

Not yet tested on an X4 Pro. Verify the plugin API signatures and the service response on the actual CrossPoint firmware before relying on it.
