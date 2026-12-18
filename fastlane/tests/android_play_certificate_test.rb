require 'minitest/autorun'

module UI
  def self.user_error!(message)
    raise message
  end
end

ANDROID_PLAY_SIGNING_SHA1 = '26967BFB93F2E496D9829C6FAE8A4A6C3DE2DF12'
source = File.read(File.expand_path('../Fastfile', __dir__))
eval(source[source.index('module AndroidHelpers')...source.index('# Add session caching')])

class AndroidPlayCertificateTest < Minitest::Test
  DIGEST = ANDROID_PLAY_SIGNING_SHA1.downcase

  def test_build_tools_36_output
    AndroidHelpers.verify_play_certificate!("Number of signers: 1\nSigner #1 certificate SHA-1 digest: #{DIGEST}\n")
  end

  def test_build_tools_37_output
    AndroidHelpers.verify_play_certificate!("Number of signers: 1\nV3.0 Signer: certificate SHA-1 digest: #{DIGEST}\n")
  end

  def test_rejects_wrong_missing_or_multiple_signers
    [
      "Number of signers: 1\nV3.0 Signer: certificate SHA-1 digest: #{'a' * 40}\n",
      "Number of signers: 1\n",
      "Number of signers: 2\nSigner #1 certificate SHA-1 digest: #{DIGEST}\n",
      "Number of signers: 1\nV3.0 Signer: certificate SHA-1 digest: #{DIGEST}\nV2.0 Signer: certificate SHA-1 digest: #{'a' * 40}\n"
    ].each { |output| assert_raises(RuntimeError) { AndroidHelpers.verify_play_certificate!(output) } }
  end
end
