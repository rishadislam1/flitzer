; The app registers its notification name and icon; uninstalling takes them away again.
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\com.flitzer.desktop"
!macroend
