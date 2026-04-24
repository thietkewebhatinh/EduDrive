@echo off
echo ========================================================
echo BACKUP DU LIEU TU CLOUDFLARE D1 (Database: hoc-ai)
echo ========================================================

cd /d "e:\Users\HT-IT\Desktop\2026\AI AGENT APP TOOL\Hoc-Ai"

echo Dang ket noi voi Cloudflare va tai du lieu ve...
echo (Vui long doi trong it phut)
echo.

call npx wrangler d1 export hoc-ai --remote --output=./backup_database_hoc_ai.sql

echo.
echo ========================================================
if exist "backup_database_hoc_ai.sql" (
    echo THANH CONG! Da luu file backup tai:
    echo e:\Users\HT-IT\Desktop\2026\AI AGENT APP TOOL\Hoc-Ai\backup_database_hoc_ai.sql
) else (
    echo CO LOI XAY RA! Khong tim thay file backup.
)
echo ========================================================
pause
