# Installation

## Windows

Requires 64-bit Windows 10 or 11.

1. Run `Flitzer-Setup-<version>-x64.exe`.
2. The installer is not code-signed yet, so SmartScreen warns. Check that the file came from a source you trust, then choose **More info → Run anyway**.
3. Choose whether to install for yourself only and where.

Silent install: `Flitzer-Setup-<version>-x64.exe /S /D=C:\path` (`/D` must come last, without quotes).

## Update

Flitzer does not update itself. Run the newer installer; it replaces the program and keeps your data. Before changing the database format, the app keeps a copy beside it (`flitzer.db.backup-vN`). An older version refuses to open a newer database.

## Uninstall

Use **Settings → Apps** in Windows. Your data in `%APPDATA%\Flitzer` is kept; delete that folder to remove it.

## Recover data

- **After a failed update:** close Flitzer, rename `flitzer.db`, and copy the latest `flitzer.db.backup-vN` to `flitzer.db`.
- **"The database is damaged":** Flitzer leaves the file untouched. Restore your own backup, or rename the file to start empty.

## The team server (optional)

See the [flitzerAPI](https://github.com/rishadislam1/flitzerAPI) README for PostgreSQL, keys, email and reverse proxies, and its [deployment guide](https://github.com/rishadislam1/flitzerAPI/blob/main/docs/DEPLOYMENT.md) for Docker, free hosting and Google sign-in.

macOS and Linux installers are not built or tested.
