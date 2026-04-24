@echo off
echo ========================================================
echo DEPLOY DU AN THU 2 LEN CLOUDFLARE (Ten: hocai)
echo Dung chung Database voi hoc-ai
echo ========================================================
cd /d "e:\Users\HT-IT\Desktop\2026\AI AGENT APP TOOL\Hoc-Ai"

echo 1. Build ung dung...
call npm run build

echo.
echo 2. Deploy len project moi co ten la 'hocai'...
call npx wrangler pages deploy dist --project-name hocai

echo.
echo ========================================================
echo CHU Y QUAN TRONG:
echo Dang thiet lap Mat khau bao mat (JWT_SECRET) cho du an moi.
echo Wrangler se yeu cau ban nhap gia tri cho JWT_SECRET.
echo (Ban nen nhap giong voi ben hoc-ai de hoat dong dong nhat, 
echo VD: edudrive-default-secret-2024)
echo ========================================================
call npx wrangler pages secret put JWT_SECRET --project-name hocai

echo.
echo ========================================================
echo HOAN THANH DEPLOY!
echo Trang web thu 2 hien dang duoc phuc vu tai: https://hocai.pages.dev
echo Va su dung chung 100%% du lieu voi https://hoc-ai.pages.dev
echo ========================================================
pause
