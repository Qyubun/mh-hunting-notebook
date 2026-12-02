@echo off
chcp 65001 > nul
rem 取り込み済みのデータと画面を GitHub に送り、GitHub Pages の公開版を更新する
cd /d "%~dp0"
git add -A
git commit -m "更新 %date% %time:~0,5%"
git push
echo.
echo 数分後に https://qyubun.github.io/mh-hunting-notebook/ に反映されます
pause
