@echo off
chcp 65001 > nul
rem 取り込み済みのデータと画面を GitHub に送り、GitHub Pages の公開版を更新する
rem （クラウドの定期実行が新作情報を足しているので、先にそれを取り込んでから送る）
cd /d "%~dp0"
git add -A
git commit -m "更新 %date% %time:~0,5%"
git pull --rebase
if errorlevel 1 (
  echo.
  echo 取り込みで食い違いが出ました。Claude に相談してください。
  pause
  exit /b 1
)
git push
echo.
echo 数分後に https://qyubun.github.io/mh-hunting-notebook/ に反映されます
pause
