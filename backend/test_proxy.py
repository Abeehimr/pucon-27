import unittest

from serve_production import trusted_proxy_address


class ProxySettingsTests(unittest.TestCase):
    def test_single_explicit_caddy_address(self):
        self.assertEqual(trusted_proxy_address("172.22.0.2"), "172.22.0.2")
        self.assertEqual(trusted_proxy_address("fd00:0::2"), "fd00::2")

    def test_rejects_wildcard_ranges_lists_and_localhost(self):
        for value in ("", "*", "10.0.0.0/8", "127.0.0.1", "0.0.0.0", "::", "172.22.0.2,172.22.0.3",
                      "224.0.0.1", "fe80::1%eth0"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                trusted_proxy_address(value)
