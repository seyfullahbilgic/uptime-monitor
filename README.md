# UptimeWatch

UptimeWatch, HTTP/S ve anahtar kelime kontrolleri yapan bir erişilebilirlik izleme uygulamasıdır. Yanıt süresini ve erişilebilirlik oranını ölçer, kesinti başlangıç ve bitişlerini kaydeder, SMTP ve webhook üzerinden durum değişikliği bildirir.

## Docker Compose

```sh
git clone https://github.com/seyfullahbilgic/uptime-monitor.git
cd uptime-monitor
cp .env.example .env
```

`.env` dosyasında `ADMIN_PASSWORD`, `CRON_SECRET` ve `POSTGRES_PASSWORD` için ayrı, rastgele değerler belirleyin. Her biri için `openssl rand -hex 32` kullanabilirsiniz.

```sh
docker compose up -d --build
```

Panel [localhost:3000](http://localhost:3000), durum sayfası [localhost:3000/status.html](http://localhost:3000/status.html) adresindedir. Compose, Postgres ve PostgREST'i özel ağda çalıştırır. Postgres verileri `pgdata` biriminde kalıcıdır. Yönetim panelini uzaktan kullanmak için HTTPS sağlayan bir ters vekil kullanın. SMTP gerekli ise `.env` dosyasındaki SMTP değişkenlerini doldurun.

## Vercel ve Supabase

1. Yeni Supabase veritabanında SQL Editor ile önce [şemayı](supabase/schema.sql), ardından [migrasyonu](supabase/migrations/001_release_readiness.sql) çalıştırın. UptimeWatch zaten kuruluysa yalnız migrasyonu çalıştırın. Migrasyon mevcut monitör ve geçmiş kayıtlarını korur. Eski monitörlerin yayın görünürlüğünü panelden ayrı ayrı etkinleştirin.
2. Mevcut GitHub deposunu bir Vercel projesine bağlayın. Sunucu ortam değişkenlerine `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `ADMIN_PASSWORD` ve `CRON_SECRET` ekleyin. SMTP için isteğe bağlı `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` ve `NOTIFY_FROM` değerlerini tanımlayın.
3. Dağıtın. Depo Vercel Hobby ile uyumlu günlük zamanlamayı korur. Dakikalık kontroller için Pro veya Enterprise planında `vercel.json` içindeki zamanlamayı `* * * * *` yapın. Hobby planında dakikalık kontroller için harici zamanlayıcıdan her dakika `GET /api/cron/run-checks` isteğini `Authorization: Bearer <CRON_SECRET>` başlığıyla gönderin.

[Vercel cron yapılandırması](https://vercel.com/docs/schedules/cron-jobs)

## Kullanım

Panelde **Admin Girişi** ile oturum açıp **Monitör Ekle** seçeneğini kullanın. Monitör başına 1–1440 dakika kontrol aralığı ve 1–60 saniye zaman aşımı seçebilirsiniz. Zamanlayıcı dakikada bir vadesi dolan, duraklatılmamış monitörleri işler. Yoğunluk olduğunda kontroller sonraki çalıştırmaya kalabilir. HTTP izleme herkese yönlendirilebilir HTTP/S adreslerini destekler. Anahtar kelime kontrolü yanıtın ilk 1 MiB'ını işleyebilir.

**Durum sayfasında yayınla** seçeneği işaretlenen monitörler `/status.html` sayfasında görünür. Monitör adını herkese açık olacak şekilde seçin. Hedef ve webhook URL'leri, e-posta adresleri, anahtar kelimeler ve ham kontrol hataları yönetim API'sine aittir. Admin parolası tarayıcı sekmesinin belleğinde tutulur. Sayfa yenilenince tekrar giriş yapın.

Bildirim kanalları birbirinden bağımsız çalışır. Webhook alıcısı JSON POST ile `monitor_id`, `name`, `url`, `status` ve `timestamp` alanlarını alır. Alıcının farklı bir yük biçimine ihtiyacı varsa bir adaptör kullanın. Başarısız bildirimler uygulama günlüklerinde görünür.

## API

| Yöntem ve yol | İşlem |
| --- | --- |
| `GET /api/monitors` | Görünür monitörler |
| `GET /api/monitors?id=UUID` | Görünür monitörün son kontrolleri, kesintileri ve erişilebilirlik oranı |
| `GET /api/stats` | Görünür monitörlerin özet istatistikleri |
| `POST /api/monitors` | Monitör ekle |
| `PUT /api/monitors?id=UUID` | Monitör düzenle |
| `PATCH /api/monitors?id=UUID&action=check` | Manuel kontrol başlat |
| `PATCH /api/monitors?id=UUID&action=pause` | Zamanlanmış kontrolleri duraklat |
| `PATCH /api/monitors?id=UUID&action=resume` | Zamanlanmış kontrollere devam et |
| `DELETE /api/monitors?id=UUID` | Monitörü ve geçmişini sil |
| `GET /api/cron/run-checks` | Vadesi gelen kontrolleri çalıştır |

Monitör ve istatistik isteklerinde `x-admin-token` başlığı yönetim erişimi sağlar. Yazma işlemlerinde bu başlık zorunludur. Cron, ayrı Bearer kimlik bilgisiyle çalışır.

## Geliştirme

Node.js 22 ile `npm ci` ve `npm test` çalıştırın. İzole entegrasyon testleri için `.env` dosyasını hazırladıktan sonra aşağıdaki komutları kullanın.

```sh
docker compose -p uptimewatch-test -f compose.yaml -f test/compose.yaml up -d --build app target mail
docker compose -p uptimewatch-test -f compose.yaml -f test/compose.yaml run --rm tests
docker compose -p uptimewatch-test -f compose.yaml -f test/compose.yaml down -v
```

## Lisans

[MIT](LICENSE)
