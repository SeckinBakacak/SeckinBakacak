# Nebula Avcıları

Mobil öncelikli, tarayıcıda çalışan çok oyunculu uzay oyunu (uzay MMO türünde, özgün bir oyun).
Telefondan ve bilgisayardan tarayıcıyla girilir, uygulama yüklemek gerekmez.

## Şu an oyunda olanlar (v0.1)
- 6000×6000 harita, ortada güvenli **Üs İstasyonu** (can/kalkan dolar, PvP yok, uzaylılar giremez)
- 3 uzaylı türü: **Kıvılcım** (pasif), **Avcı** (saldırgan), **Kolos** (boss)
- Lazer (otomatik ateş) ve roket (3 sn bekleme)
- Kredi ve kristal kazanma, kutu toplama, XP ve seviye
- Hangar: Lazer / Kalkan / Gövde / Motor / Roket geliştirmeleri
- Üs dışında oyuncular arası savaş (PvP), genel sohbet
- Tek kişilik çevrimdışı mod (sunucusuz test için)

## Kontroller (telefon)
- Boş yere dokun → git (basılı tut → parmağını takip eder)
- Düşmana dokun → hedef seç, tekrar dokun → saldır
- **SALDIR** tuşu: hedef yoksa en yakın düşmanı seçer ve saldırır
- Mini haritaya dokun → oraya git
- Bilgisayarda: Boşluk/1 = saldır, 2/R = roket, H = hangar, Esc = hedefi bırak

## Klasörler
| Yol | Ne işe yarar |
|---|---|
| `shared/sim.js` | Oyun motoru (kurallar, NPC yapay zekası, savaş). Sunucu ve çevrimdışı mod ortak kullanır |
| `server/index.js` | WebSocket sunucusu + statik dosyalar + oyuncu kayıtları |
| `public/` | Telefon/tarayıcı istemcisi (çizim, dokunmatik kontroller, arayüz) |
| `tools/build-standalone.js` | Sunucusuz tek HTML dosyası üretir |

## Bilgisayarsız, telefondan sunucu açma (Render.com, ücretsiz)
1. Telefonundan https://render.com adresine gir, **GitHub ile kaydol**.
2. **New → Blueprint** seç, bu depoyu (`SeckinBakacak`) seç. Render kök klasördeki `render.yaml` dosyasını görüp kurulumu kendisi yapar.
   - Blueprint dosyayı bulamazsa: **New → Web Service** → depoyu seç →
     Root Directory: `space-game`, Build: `npm install`, Start: `npm start`, Plan: Free.
3. Birkaç dakika sonra sana `https://nebula-avcilari-xxxx.onrender.com` gibi bir adres verir. Bu adresi arkadaşlarınla paylaş, herkes aynı haritada oynar.

Not: Ücretsiz planda sunucu 15 dk kimse girmezse uyur, ilk girişte ~1 dk açılması sürer. Ücretsiz planda disk kalıcı değildir, sunucu yeniden başlarsa oyuncu kayıtları sıfırlanabilir (sonraki adımda veritabanı ekleyeceğiz).

## Bilgisayarda çalıştırma
```bash
cd space-game
npm install
npm start        # http://localhost:3000
```

## Yol haritası (sırayla)
- [ ] Hesap sistemi (şifre ile giriş) + veritabanı (kalıcı kayıt)
- [ ] Birden fazla harita ve haritalar arası geçiş kapıları
- [ ] Gemi satın alma (farklı gemi sınıfları), ekipman yuvaları
- [ ] Şirketler/takımlar, şirket savaşları
- [ ] Görevler, günlük ödüller, sıralama tablosu
- [ ] Ses efektleri, daha fazla görsel efekt
- [ ] Uygulama olarak yükleme (PWA), sonra Android mağazası
