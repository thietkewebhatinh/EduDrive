@echo off
echo ========================================================
echo KHOI DONG SERVER LOCALHOST EDU-DRIVE
echo ========================================================

cd /d "e:\Users\HT-IT\Desktop\2026\AI AGENT APP TOOL\Hoc-Ai"

echo.
echo 1. Cai dat cac thu vien (npm install)...
call npm install

echo.
echo 2. Tao file bien moi truong (.dev.vars)...
if not exist .dev.vars (
    echo JWT_SECRET=edudrive-default-secret-2024 > .dev.vars
    echo [OK] Da tao .dev.vars
)

echo.
echo 3. Chay migrations (Tao bang trong Database)...
call npx wrangler d1 migrations apply hoc-ai --local

echo.
echo 4. Cai dat du lieu mau (Seed data)...
call npx wrangler d1 execute hoc-ai --local --file=./seed.sql

echo.
echo 5. Build ung dung (npm run build)...
call npm run build

echo.
echo ========================================================
echo 6. SERVER DANG CHAY!
echo.
echo Vui long mo trinh duyet va truy cap: http://localhost:3000
echo Tai khoan Admin: admin / admin123
echo Nhan Ctrl+C de tat server.
echo ========================================================
echo.
call npx wrangler pages dev dist --d1=hoc-ai --local --port 3000

pause
