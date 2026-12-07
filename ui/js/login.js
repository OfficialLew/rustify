import { h, Button, GlassPanel, Segmented } from "./components.js";
import * as backend from "./backend.js";
import { t, lang, setLanguage } from "./i18n.js";

// İlk açılış: Client ID girişi, sonra Spotify ile giriş.
// onDone(status) giriş tamamlanınca çağrılır.
export function LoginScreen(status, onDone) {
  const root = h("div", { class: "login" });
  let busy = false;
  let error = "";
  let editingId = !status.hasClientId;
  let mode = "own"; // "own": kendi geliştirici uygulaması | "friend": bir arkadaşın paylaştığı Client ID

  const input = h("input", { class: "field", type: "text", spellcheck: "false", autocomplete: "off" });

  const REDIRECT = "http://127.0.0.1:8898/callback";
  const copyBtn = h("button", { class: "link inline" });
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(REDIRECT);
      copyBtn.textContent = t("Kopyalandı");
      setTimeout(() => { copyBtn.textContent = t("Kopyala"); }, 1500);
    } catch { /* pano erişilemezse adres zaten seçilebilir metin */ }
  });

  function draw() {
    input.placeholder = t("Client ID (32 karakter)");
    copyBtn.textContent = t("Kopyala");
    input.setAttribute("aria-label", "Spotify Client ID");
    const err = error ? h("p", { class: "error", role: "alert" }, error) : null;
    let body;
    if (editingId) {
      const own = mode === "own";
      body = [
        h("p", { class: "lead" }, t("Rustify'ın Spotify'a bağlanması için bir Client ID (uygulama anahtarı) gerekiyor. Şifren hiçbir yerde saklanmaz.")),
        Segmented({
          options: [{ value: "own", label: t("Kendi anahtarım") }, { value: "friend", label: t("Arkadaşımın anahtarı") }],
          value: mode, label: t("Anahtar türü"),
          onChange: (v) => { mode = v; error = ""; draw(); },
        }),
        own
          ? h("ol", { class: "steps" },
            h("li", {}, h("button", { class: "link inline", onClick: () => backend.openSpotifyDashboard() }, t("Spotify geliştirici panelini aç")), t(" ve yeni bir uygulama oluştur.")),
            h("li", {}, t("Redirect URI olarak "), h("code", {}, REDIRECT), t(" ekle."), " ", copyBtn),
            h("li", {}, t("Kullanılacak API olarak Web API ve Web Playback SDK'yı işaretle, kaydet.")),
            h("li", {}, t("Client ID'yi aşağıya yapıştır.")))
          : h("ol", { class: "steps" },
            h("li", {}, t("Premium hesabı olan bir arkadaşın, kendi anahtarını oluşturmuş olsun.")),
            h("li", {}, t("Arkadaşın, Spotify geliştirici panelinde Settings > User Management bölümüne senin Spotify e-posta adresini eklesin.")),
            h("li", {}, t("Sana verdiği Client ID'yi aşağıya yapıştır."))),
        h("p", { class: "note" }, own
          ? t("Bu yol için Spotify Premium gerekir. Anahtarını en fazla 4 arkadaşınla paylaşabilirsin.")
          : t("Premium değilsen de olur: Rustify'da gezinirsin, şarkılar Spotify uygulamasında açılır. Bir anahtarı en fazla 5 kişi kullanabilir.")),
        input,
        err,
        Button(t("Devam"), { primary: true, onClick: saveId }),
      ];
    } else {
      body = [
        h("p", { class: "lead" }, status.needsPermissions
          ? t("Müzik çalabilmek için Spotify'dan birkaç ek izin gerekiyor. Bir kez daha giriş yap; tarayıcın açılacak, onayladıktan sonra buraya dönersin.")
          : t("Spotify hesabınla giriş yap. Tarayıcın açılacak, onayladıktan sonra buraya dönersin.")),
        err,
        Button(busy ? t("Tarayıcıda onay bekleniyor…") : t("Spotify ile giriş yap"), { primary: true, onClick: doLogin }),
        busy
          ? h("button", { class: "link", onClick: () => backend.cancelLogin() }, t("İptal"))
          : h("button", { class: "link", onClick: () => { editingId = true; error = ""; draw(); } }, t("Client ID'yi değiştir")),
      ];
    }
    const btn = body.find((n) => n?.classList?.contains("btn"));
    if (btn && busy) btn.disabled = true;
    const other = lang() === "en" ? "tr" : "en";
    const langBtn = h("button", { class: "link lang-link", onClick: () => { setLanguage(other); draw(); } }, other === "en" ? "English" : "Türkçe");
    root.replaceChildren(GlassPanel({ class: "raised login-card" }, h("div", { class: "brand-lg" }, "Rustify"), ...body.filter(Boolean), langBtn));
    if (editingId) input.focus();
  }

  async function saveId() {
    error = "";
    try {
      await backend.setClientId(input.value);
      editingId = false;
    } catch (e) { error = e.message; }
    draw();
  }

  async function doLogin() {
    if (busy) return;
    busy = true; error = ""; draw();
    try {
      onDone(await backend.login());
      return;
    } catch (e) { error = e.message; }
    busy = false; draw();
  }

  input.addEventListener("keydown", (e) => { if (e.key === "Enter") saveId(); });
  draw();
  return root;
}
