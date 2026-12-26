# M.S.K Reader: روم میں سب مل کر PDF / کتاب پڑھیں

ہوسٹ فائل کھولتا ہے، روم کے سب لوگ وہی فائل دیکھتے ہیں۔

## کیا چلتا ہے
- PDF، Word (`.docx`)، `.txt`، تصویریں
- **پریزنٹیشن (PowerPoint):** پہلے `File → Save As → PDF` کریں، پھر وہ PDF اپلوڈ کریں۔
- اپلوڈ کی حد 25 MB۔ اس سے بڑی فائل **Open link** سے (100 MB تک)۔

## کمپیوٹر پر چلانا
1. زپ Extract کریں۔
2. Python انسٹال ہو۔ Windows: `start-windows.bat` پر ڈبل کلک۔ Mac / Linux: `sh start-mac-linux.sh`
3. `http://localhost:8000` کھولیں۔ یہاں آپ اکیلے ہوسٹ ہیں (ٹیسٹ موڈ)۔

## Free4Talk میں لگانا
1. https://github.com پر **New repository** → نام `msk-reader` → **Public** → Create۔
2. **uploading an existing file** → `msk-reader` فولڈر کے **اندر** کی ساری چیزیں (`vendor` فولڈر سمیت) گھسیٹ کر ڈالیں → **Commit changes**۔
3. **Settings → Pages → Deploy from a branch → main, / (root) → Save**۔
4. چند منٹ بعد `https://USERNAME.github.io/msk-reader/` کھولیں۔
5. اپنے روم کے پتے کے آخر میں `?app-store-dev=true` لگائیں (پہلے سے `?` ہو تو `&app-store-dev=true`)۔
6. **App Store → Add New App** → Name: `M.S.K Reader` → Description: `Read PDFs, books and documents together.` → Endpoint: `https://USERNAME.github.io/msk-reader` (آخر میں `/` نہیں) → **Add**۔

## استعمال
- ہوسٹ: **Upload file**۔ ہوسٹ جہاں scroll کرے، سب وہیں پہنچتے ہیں۔
- دیکھنے والا خود scroll کرے تو الگ پڑھ سکتا ہے۔ **Follow host** دبا کر واپس ہوسٹ کے ساتھ۔
- فائل ہوسٹ کے براؤزر سے ٹکڑوں میں جاتی ہے۔ بڑی فائل میں وقت لگتا ہے (اندازاً 10 MB ≈ آدھا منٹ یا زیادہ)۔
- ہوسٹ صفحہ refresh کرے تو فائل دوبارہ اپلوڈ کرنی ہوگی۔

## ٹولز
- **ہوسٹ (نیچے والی پٹی):** ہائی لائٹ (لائن پر ٹیپ کریں یا کھینچیں)، قلم، سرخ پوائنٹر، ربڑ، 4 رنگ، واپس، صفحہ صاف۔ سب کو نظر آتا ہے۔
- Word / text فائل میں صرف ہائی لائٹ اور ربڑ: الفاظ select کریں یا پیراگراف پر ٹیپ کریں۔
- **ہر شخص (اوپر):** تلاش، بک مارک، رات کا صفحہ، فل سکرین، زوم۔
- سکین شدہ PDF میں تلاش نہیں چلتی؛ ہائی لائٹ باکس کھینچ کر ہوتا ہے۔
- نئی فائل کھولنے یا ہوسٹ کے refresh کرنے پر ہائی لائٹ مٹ جاتے ہیں۔

## بڑی کتاب (Open link)
فائل کو اپنی GitHub repository میں `books` فولڈر میں ڈالیں (GitHub ویب اپلوڈ کی حد 25 MB ہے)، پھر لنک دیں:
`https://USERNAME.github.io/msk-reader/books/kitab.pdf`
Google Drive کا share لنک **نہیں** چلتا۔ public repository میں صرف وہ کتاب ڈالیں جسے بانٹنے کی آپ کو اجازت ہو۔
