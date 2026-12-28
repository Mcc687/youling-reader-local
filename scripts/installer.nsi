Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 32
Name "文本查看器"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\YoulingReaderLocal"
BrandingText "文本查看器  ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "文本查看器"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "文本查看器 · 离线安装程序 (x64)"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Youling Reader Local"

!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "WinVer.nsh"
!include "Win\COM.nsh"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\YoulingReaderLocal"
!define EXE "YoulingReaderLocal.exe"
!define LINK "$SMPROGRAMS\文本查看器.lnk"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装文本查看器 ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "此安装程序已包含运行所需的组件，无需联网。$\r$\n$\r$\n安装前请从托盘菜单退出正在运行的文本查看器。升级会保留当前用户的书架、阅读进度和设置。$\r$\n$\r$\n安装后可从开始菜单打开应用。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "打开文本查看器"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

; Read the existing Start menu target to locate pre-installer copies.
!macro ShortcutTarget
  StrCpy $3 ""
  ${If} ${FileExists} "${LINK}"
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
    ${If} $0 P<> 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      ${If} $1 P<> 0
        ${IPersistFile::Load} $1 '("${LINK}",0).r2'
        ${If} $2 = 0
          ${IShellLink::GetPath} $0 '(.r3,${NSIS_MAX_STRLEN},0,0)'
        ${EndIf}
        ${IUnknown::Release} $1 ""
      ${EndIf}
      ${IUnknown::Release} $0 ""
    ${EndIf}
  ${EndIf}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "需要 Windows 10 或更高版本的 64 位系统。" /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  ReadRegStr $4 HKCU "${KEY}" "InstallLocation"
  ${If} $4 != ""
    StrCpy $INSTDIR "$4"
  ${Else}
    !insertmacro ShortcutTarget
    ${GetParent} "$3" $4
    ${If} $3 == "$4\${EXE}"
    ${AndIf} ${FileExists} "$4\resources\app\package.json"
      StrCpy $INSTDIR "$4"
    ${EndIf}
  ${EndIf}
FunctionEnd

!macro CheckClosed
  retry:
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\${EXE}",i 0x40000000,i 0,p 0,i 3,i 0,p 0)p.r0'
    ${If} $0 P= -1
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "无法更新程序文件。请从托盘菜单退出文本查看器，并确认当前用户可以写入安装目录。" /SD IDCANCEL IDRETRY retry
      Abort
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
!macroend

Section "文本查看器"
  !insertmacro CheckClosed
  SetOutPath "$INSTDIR"
  File /r "${STAGE}\payload\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "${LINK}" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0 SW_SHOWNORMAL "" "文本查看器"
  WriteRegStr HKCU "${KEY}" "DisplayName" "文本查看器"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE}
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetRegView 64
  !insertmacro CheckClosed
  !insertmacro ShortcutTarget
  ${If} $3 == "$INSTDIR\${EXE}"
    Delete "${LINK}"
  ${EndIf}
  ReadRegStr $4 HKCU "${KEY}" "InstallLocation"
  ${If} $4 == $INSTDIR
    DeleteRegKey HKCU "${KEY}"
  ${EndIf}
  !include "${STAGE}\remove.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
