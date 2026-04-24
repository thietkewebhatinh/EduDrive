@echo off
echo ========================================================
echo Dang day code len GitHub: thietkewebhatinh/EduDrive
echo ========================================================

cd /d "e:\Users\HT-IT\Desktop\2026\AI AGENT APP TOOL\Hoc-Ai"

echo 1. Khoi tao Git...
git init

echo 2. Them file vao Git...
git add .

echo 3. Tao commit...
git commit -m "Initial commit for EduDrive"

echo 4. Chuyen sang nhanh main...
git branch -M main

echo 5. Khai bao remote origin...
git remote remove origin 2>nul
git remote add origin https://github.com/thietkewebhatinh/EduDrive.git

echo 6. Push code len GitHub...
git push -u origin main

echo ========================================================
echo HOAN THANH! Ban co the tat cua so nay.
echo ========================================================
pause
