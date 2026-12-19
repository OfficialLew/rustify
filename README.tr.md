<p align="center">
  <img src="docs/banner.png" alt="Rustify: Windows 11 için hafif ve şık bir Spotify istemcisi" width="100%">
</p>

<p align="center">
  <a href="https://github.com/OfficialLew/rustify/releases/latest"><img alt="İndir" src="https://img.shields.io/github/v/release/OfficialLew/rustify?label=indir&style=for-the-badge&color=e2632d"></a>
  <a href="LICENSE"><img alt="MIT lisansı" src="https://img.shields.io/github/license/OfficialLew/rustify?label=lisans&style=for-the-badge&color=3b4a8f"></a>
  <img alt="Windows 10/11" src="https://img.shields.io/badge/windows-10%20%7C%2011-2b2d36?style=for-the-badge">
</p>

<p align="center">
  <a href="README.md">English</a> · <b>Türkçe</b> · <a href="https://officiallew.github.io/rustify/tr/">Web sitesi</a>
</p>

Windows 11 için Rust ve Tauri ile yazılmış, hafif ve şık bir Spotify istemcisi.

https://github.com/user-attachments/assets/ff30c262-9c40-441c-91fb-221725d40bff

<p align="center">
  <img src="docs/screenshot-nowplaying.png" alt="Kapaktan renklerle Şimdi Çalıyor ekranı" width="49%">
  <img src="docs/screenshot-artist.png" alt="Oynatıcı çubuğuyla sanatçı sayfası" width="49%">
  <img src="docs/screenshot-album.png" alt="Şarkı sayısı ve süresiyle albüm sayfası" width="49%">
  <img src="docs/screenshot-menu.png" alt="Sağ tık menüsü: beğen, çalma listesine ekle, sıraya ekle" width="49%">
  <img src="docs/screenshot-discography.png" alt="Sanatçı diskografisi" width="49%">
  <img src="docs/screenshot-setup.png" alt="İlk açılış: Client ID seçimi" width="49%">
</p>

> Rustify bağımsız, ticari olmayan bir açık kaynak projedir. Spotify ile bir bağlantısı yoktur; Spotify tarafından onaylanmamış ya da desteklenmemiştir. Spotify, Spotify AB'nin ticari markasıdır.

## Özellikler

- Ana sayfa, arama, kitaplık, beğenilen şarkılar, çalma listeleri, albüm ve sanatçı sayfaları, profilin ve en çok dinlediklerin
- Senkronize şarkı sözleri, çalma sırası ve kapaktan alınan renklerle "Şimdi Çalıyor" ekranı
- Şarkı ve albüm beğenme, çalma listesine şarkı ekleme, kendi listelerini oluşturma, yeniden adlandırma ve silme (şarkıya sağ tıkla)
- Spotify Connect: bu bilgisayarda çal ya da telefonunu, hoparlörünü, TV'ni yönet
- Canlı kitaplık: ana sayfa, beğenilenler ve çalma listeleri arka planda sessizce yenilenir; yerel "son çalınanlar" şarkıyı hemen gösterir (Spotify geç yazabilir)
- Albüm ve çalma listesi toplamları (şarkı sayısı ve süre)
- GitHub sürümlerinden imzalı otomatik güncelleme (kurmadan önce sorar, kapatılabilir)
- Medya tuşları ve Windows medya kartı, sistem tepsisi, bildirimler, Windows ile başlama
- Türkçe ve İngilizce, koyu ve açık tema
- Küçük: kurulum dosyası yaklaşık 3 MB

## İndirme

**[⬇ En yeni sürümü indir](https://github.com/OfficialLew/rustify/releases/latest)**: `Rustify_x.y.z_x64-setup.exe` dosyasını indirip çalıştır. Yönetici izni gerekmez.

Kurulum dosyası henüz dijital olarak imzalı olmadığı için Windows "Windows bilgisayarınızı korudu" diyebilir. **Ek bilgi → Yine de çalıştır**'a tıkla.

## İlk açılış: Client ID

Spotify, uygulamaların sunucularıyla yalnızca **Client ID** denen bir uygulama anahtarıyla konuşmasına izin veriyor. Bunun gibi açık kaynak bir uygulama için herkesin kullanacağı ortak bir anahtara izin vermiyor; bu yüzden herkes (ya da küçük bir arkadaş grubu) kendi anahtarını kullanır. Rustify ilk açılışta iki yol sunar:

### Kendi anahtarım (Spotify Premium gerekir)

1. [Spotify geliştirici panelini](https://developer.spotify.com/dashboard) aç ve bir uygulama oluştur (adı önemli değil).
2. **Redirect URI** olarak `http://127.0.0.1:8898/callback` ekle.
3. **APIs used** bölümünde **Web API** ve **Web Playback SDK**'yı işaretle, kaydet.
4. **Client ID**'yi Rustify'a yapıştır.

Anahtarını en fazla 4 arkadaşınla paylaşabilirsin: panelde **Settings → User Management** bölümüne onların Spotify e-posta adreslerini ekle.

### Arkadaşımın anahtarı (Premium şart değil)

Premium hesabı olan bir arkadaşından, kendi uygulamasının **Settings → User Management** bölümüne senin Spotify e-postanı eklemesini iste; sonra sana verdiği Client ID'yi yapıştır.

### Premium olmadan

Rustify'ın içinde müzik çalmak Premium gerektirir; bu, tüm üçüncü parti oynatıcılar için Spotify'ın kuralıdır. Premium olmadan da her şeyde gezinebilirsin; çal'a basınca şarkı resmi Spotify uygulamasında (kurulu değilse open.spotify.com'da) açılır.

## Gizlilik

- Girişi Spotify'ın kendi sayfasında yaparsın; Rustify şifreni hiç görmez.
- Giriş anahtarları düz dosyada değil, Windows Kimlik Bilgisi Yöneticisi'nde saklanır.
- Rustify yalnızca Spotify ile, şarkı sözleri için [LRCLIB](https://lrclib.net) ile (sanatçı, şarkı, albüm adı ve süre) ve sanatçı tanıtımları için Vikipedi ile (sanatçı adı) konuşur. Analiz ya da izleme yoktur.
- Güncelleme: Rustify açılışta GitHub'a yalnızca en son sürüm numarasını sorar (Ayarlar'dan kapatabilirsin). Güncellemeler imzalıdır ve sen onaylamadan kurulmaz.
- Yerel "son çalınanlar" listesi yalnızca bilgisayarında tutulur, çıkış yapınca silinir.

## Kaynak koddan derleme

Gerekenler: Windows 10/11, [Rust](https://rustup.rs) (stable) ve [Node.js](https://nodejs.org) 18 ya da üstü (yalnızca Tauri komut satırı aracı için).

```powershell
git clone https://github.com/OfficialLew/rustify.git
cd rustify
cargo run -p rustify                          # geliştirme sürümü
npx --yes "@tauri-apps/cli@2" build           # kurulum dosyası: target\release\bundle\nsis
```

## Lisans

[MIT](LICENSE). Uygulamayla gelen üçüncü parti dosyalar kendi lisanslarını korur: Inter yazı tipi ([OFL](ui/fonts/Inter-OFL-LICENSE.txt)) ve Lucide simgeleri ([ISC](ui/icons/Lucide-LICENSE.txt)).
