"""Regression guards for self-hosted brand typography (Performance P0).

Verifies the fonts are local WOFF2 files, licensed under SIL OFL 1.1, declared
with non-blocking `font-display: swap` in the bundled theme stylesheet, that no
runtime template/CSS references an external font provider, and that Django's
hashed static pipeline rewrites the font URLs during `collectstatic`.
"""

from pathlib import Path
import re
import tempfile

from django.conf import settings
from django.contrib.staticfiles import finders
from django.core.management import call_command
from django.test import Client, SimpleTestCase, TestCase, override_settings
from django.urls import reverse

FONT_FILES = {
    "bricolage-grotesque-var.woff2": "Bricolage Grotesque",
    "instrument-sans-var.woff2": "Instrument Sans",
}
LICENSE_FILES = {
    "OFL-BricolageGrotesque.txt": "Copyright 2022 The Bricolage Grotesque Project Authors",
    "OFL-InstrumentSans.txt": "Copyright 2022 The Instrument Sans Project Authors",
}
EXTERNAL_FONT_HOSTS = (
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "fonts.bunny.net",
    "use.typekit.net",
    "use.fontawesome.com",
)


class SelfHostedFontAssetTests(SimpleTestCase):
    def test_woff2_assets_exist_and_are_valid_woff2(self):
        for filename, _family in FONT_FILES.items():
            found = finders.find(f"fonts/{filename}")
            self.assertTrue(found, f"Missing static font asset: {filename}")
            path = Path(found)
            data = path.read_bytes()
            self.assertEqual(data[:4], b"wOF2", f"{filename} is not a WOFF2 file")
            self.assertGreater(len(data), 10_000, f"{filename} looks truncated")
            # Guard against shipping full multi-axis fonts or unused weights.
            self.assertLess(len(data), 120_000, f"{filename} is unexpectedly large")

    def test_license_files_are_shipped_and_are_sil_ofl(self):
        for filename, copyright_line in LICENSE_FILES.items():
            found = finders.find(f"fonts/{filename}")
            self.assertTrue(found, f"Missing license file: {filename}")
            text = Path(found).read_text(encoding="utf-8")
            self.assertIn(copyright_line, text)
            self.assertIn("SIL OPEN FONT LICENSE Version 1.1", text)

    def test_theme_css_declares_local_non_blocking_font_faces(self):
        found = finders.find("css/theme.css")
        self.assertTrue(found)
        css = Path(found).read_text(encoding="utf-8")
        for host in EXTERNAL_FONT_HOSTS:
            self.assertNotIn(host, css)
        self.assertNotIn("@import", css)
        self.assertEqual(css.count("@font-face"), 2)

        bricolage = re.search(r"@font-face\s*\{[^}]*Bricolage Grotesque[^}]*\}", css)
        instrument = re.search(r"@font-face\s*\{[^}]*Instrument Sans[^}]*\}", css)
        self.assertIsNotNone(bricolage, "Bricolage Grotesque @font-face missing")
        self.assertIsNotNone(instrument, "Instrument Sans @font-face missing")

        bric = bricolage.group(0)
        self.assertIn('font-family:"Bricolage Grotesque"', bric)
        self.assertIn("font-style:normal", bric)
        self.assertIn("font-weight:700 800", bric)
        self.assertIn("font-display:swap", bric)
        self.assertIn('url("../fonts/bricolage-grotesque-var.woff2")', bric)
        self.assertIn('format("woff2")', bric)

        inst = instrument.group(0)
        self.assertIn('font-family:"Instrument Sans"', inst)
        self.assertIn("font-style:normal", inst)
        self.assertIn("font-weight:400 700", inst)
        self.assertIn("font-display:swap", inst)
        self.assertIn('url("../fonts/instrument-sans-var.woff2")', inst)
        self.assertIn('format("woff2")', inst)

    def test_existing_typography_variables_and_fallbacks_are_preserved(self):
        css = Path(finders.find("css/theme.css")).read_text(encoding="utf-8")
        self.assertIn('--display:"Bricolage Grotesque",system-ui,sans-serif;', css)
        self.assertIn('--body:"Instrument Sans",system-ui,sans-serif;', css)


class NoExternalFontDependencyTests(SimpleTestCase):
    def _runtime_files(self):
        base = Path(settings.BASE_DIR)
        files = []
        for root in (base / "templates", base / "tasks" / "templates", base / "static", base / "prototype"):
            files.extend(root.rglob("*.html"))
            files.extend(root.rglob("*.css"))
        return [p for p in files if p.is_file()]

    def test_templates_and_stylesheets_reference_no_external_font_provider(self):
        offenders = []
        for path in self._runtime_files():
            text = path.read_text(encoding="utf-8", errors="replace")
            for host in EXTERNAL_FONT_HOSTS:
                if host in text:
                    offenders.append(f"{path.relative_to(settings.BASE_DIR)} -> {host}")
        self.assertEqual(offenders, [], "External font provider references remain: " + "; ".join(offenders))

    def test_base_template_drops_external_preconnect_and_stylesheet(self):
        found = finders.find("css/theme.css")
        self.assertTrue(found)
        base = Path(settings.BASE_DIR, "templates", "base.html").read_text(encoding="utf-8")
        for host in EXTERNAL_FONT_HOSTS:
            self.assertNotIn(host, base)
        self.assertNotIn('rel="preconnect"', base)
        self.assertIn("css/theme.css", base)


class LoginPageFontDependencyTests(TestCase):
    def test_login_page_renders_with_local_font_css_only(self):
        response = Client().get(reverse("account_login"))
        self.assertEqual(response.status_code, 200)
        html = response.content.decode("utf-8")
        for host in EXTERNAL_FONT_HOSTS:
            self.assertNotIn(host, html)
        self.assertNotIn("https://fonts", html)
        self.assertIn("/static/css/theme.css", html)
        self.assertIn("/static/css/auth.css", html)


class FontStaticPipelineTests(SimpleTestCase):
    @override_settings(
        STORAGES={
            "staticfiles": {
                "BACKEND": "django.contrib.staticfiles.storage.ManifestStaticFilesStorage"
            }
        }
    )
    def test_collectstatic_hashes_font_assets_and_rewrites_css_urls(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.settings(STATIC_ROOT=tmp):
                call_command("collectstatic", interactive=False, verbosity=0)
            manifest = Path(tmp, "staticfiles.json").read_text(encoding="utf-8")
            hashed_css_match = re.search(r'"css/theme\.css":\s*"([^"]+)"', manifest)
            self.assertIsNotNone(hashed_css_match, "theme.css missing from staticfiles manifest")
            hashed_css = Path(tmp, hashed_css_match.group(1))
            self.assertTrue(hashed_css.exists(), f"Missing hashed CSS: {hashed_css}")
            css = hashed_css.read_text(encoding="utf-8")
            for family in ("bricolage-grotesque-var", "instrument-sans-var"):
                # Manifest storage rewrites ../fonts/x.woff2 to a hashed sibling.
                match = re.search(rf'url\("\.\./fonts/{family}\.[0-9a-f]{{12}}\.woff2"\)', css)
                self.assertIsNotNone(match, f"Font URL for {family} was not hashed in collected CSS")
                hashed_font = Path(tmp, "fonts", match.group(0).split("/")[-1].strip('")'))
                self.assertTrue(hashed_font.exists(), f"Missing hashed font: {hashed_font}")
                self.assertEqual(hashed_font.read_bytes()[:4], b"wOF2")
