@echo off
chcp 65001 >nul
title 学习计时
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo.
  echo 没有找到 Python。请先安装 Python 3，然后重新双击这个文件。
  echo https://www.python.org/downloads/
  echo.
  pause
  exit /b 1
)

python serve.py
if errorlevel 1 pause
