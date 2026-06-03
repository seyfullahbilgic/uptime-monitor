# UptimeWatch 🔍

UptimeRobot'a alternatif, kendi sunucunda çalışan açık kaynak uptime monitoring sistemi.

## Özellikler

- ✅ HTTP/S, Keyword kontrol tipleri
- ✅ Gerçek zamanlı HTTP kontrolleri (Vercel serverless)
- ✅ Otomatik kontrol (her 5 dakika — Vercel Cron)
- ✅ Uptime yüzdesi hesaplama (7g, 30g)
- ✅ Incident takibi (kesinti başlangıç/bitiş/süre)
- ✅ Email bildirimi (site düştüğünde/kurtarıldığında)
- ✅ Webhook desteği (Slack, Discord vb.)
- ✅ Herkese açık status sayfası
- ✅ Admin paneli (şifreli)
- ✅ Ortalama yanıt süresi takibi

## Kurulum

### 1. Supabase

1. [supabase.com](https://supabase.com) → yeni proje aç
2. SQL Editor'a gir → `supabase/schema.sql` dosyasını yapıştır ve çalıştır
3. Project Settings → API'den şunları kopyala:
   - `Project URL` → `SUPABASE_URL` 
   - `service_role` key → `SUPABASE_SERVICE_KEY`



### 2. Vercel Deploy

```bash
# Projeyi klonla
git clone https://github.com/seninadın/uptime-watch
cd uptime-watch

# Vercel CLI ile deploy
npm i -g vercel
vercel

# Environment variables ekle
vercel env add SUPABASE_URL
vercel env add SUPABASE_SERVICE_KEY
vercel env add ADMIN_PASSWORD        # admin paneli şifresi
vercel env add CRON_SECRET           # rastgele bir string

# Email bildirimi için (opsiyonel)
vercel env add SMTP_HOST             # örn: mail.domain.com
vercel env add SMTP_PORT             # 587
vercel env add SMTP_USER             # kullanıcı adı
vercel env add SMTP_PASS             # şifre
vercel env add NOTIFY_FROM           # gönderici email

# Production deploy
vercel --prod
```

### 3. Kullanım

1. `https://siteniz.vercel.app` adresine git
2. Sol alttaki **Admin Girişi** butonuna tıkla
3. `ADMIN_PASSWORD` olarak belirlediğin şifreyi gir
4. **Monitör Ekle** butonuyla sitelerini ekle
5. Herkese açık status sayfası: `https://siteniz.vercel.app/status.html`

## API Endpoints

| Endpoint | Method | Açıklama |
|---|---|---|
| `/api/monitors` | GET | Tüm monitörler |
| `/api/monitors?id=xxx` | GET | Tek monitör + checks + incidents |
| `/api/monitors` | POST | Yeni monitör (admin) |
| `/api/monitors?id=xxx` | PUT | Güncelle (admin) |
| `/api/monitors?id=xxx` | DELETE | Sil (admin) |
| `/api/monitors?id=xxx&action=check` | PATCH | Manuel kontrol (admin) |
| `/api/monitors?id=xxx&action=pause` | PATCH | Duraklat (admin) |
| `/api/monitors?id=xxx&action=resume` | PATCH | Devam et (admin) |
| `/api/stats` | GET | Genel istatistikler |
| `/api/cron/run-checks` | POST | Otomatik kontrol (Vercel Cron) |

## Proje Yapısı

```
uptime-watch/
├── api/
│   ├── _supabase.js       # Supabase client
│   ├── _checker.js        # HTTP kontrol motoru + bildirimler
│   ├── monitors.js        # CRUD API
│   ├── stats.js           # İstatistik API
│   └── cron/
│       └── run-checks.js  # 5dk'da bir çalışan cron
├── public/
│   ├── index.html         # Admin dashboard
│   ├── status.html        # Herkese açık status sayfası
│   ├── css/app.css
│   └── js/app.js
├── supabase/
│   └── schema.sql         # Veritabanı şeması
├── vercel.json
└── package.json
```

## Geliştirme (Local)

```bash
npm install
# .env.local dosyası oluştur:
# SUPABASE_URL=...
# SUPABASE_SERVICE_KEY=...
# ADMIN_PASSWORD=...
vercel dev
```

## Lisans

MIT — istediğin gibi kullan, değiştir, dağıt.
