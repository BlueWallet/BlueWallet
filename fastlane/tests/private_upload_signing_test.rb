require 'minitest/autorun'
require 'tmpdir'
require 'fileutils'
require 'open3'
require 'uri'
require 'json'

module UI
  def self.user_error!(message); raise message; end
end
ANDROID_UPLOAD_SHA256 = '92A7FFEF3234A7DC867130643AF0336D08E1972DFD324BD8E0AA47A9F5E6C759'
source = File.read(File.expand_path('../Fastfile', __dir__))
eval(source[source.index('module AndroidHelpers')...source.index('# Add session caching')])

class PrivateUploadSigningTest < Minitest::Test
  def setup
    @dir = Dir.mktmpdir
    ENV['ANDROID_HOME'] = @dir
    signer = File.join(@dir, 'build-tools', '36.0.0', 'apksigner')
    FileUtils.mkdir_p(File.dirname(signer))
    File.write(signer, '')
    File.chmod(0o700, signer)
    @credentials = { 'GIT_URL' => 'https://example.test/private', 'GIT_ACCESS_TOKEN' => 'test-token', 'ANDROID_SIGNING_DECRYPTION_PASSWORD' => 'test-decrypt', 'ANDROID_UPLOAD_KEYSTORE_PASSWORD' => 'test-password' }
    @calls = []
    @original = AndroidHelpers.method(:checked_command!)
    calls = @calls
    AndroidHelpers.define_singleton_method(:checked_command!) do |env, *args|
      calls << [env, args]
      case File.basename(args.first)
      when 'git'
        path = File.join(args.last, 'android')
        FileUtils.mkdir_p(path)
        File.write(File.join(path, 'signing-manifest.json'), JSON.generate(applicationId: 'io.bluewallet.bluewallet', keyAlias: 'release', sha256: ANDROID_UPLOAD_SHA256))
      when 'openssl' then File.write(args[args.index('-out') + 1], 'test keystore')
      when 'keytool' then "SHA256: #{ANDROID_UPLOAD_SHA256}"
      when 'apksigner'
        args.include?('verify') ? "Number of signers: 1\nSigner #1 certificate SHA-256 digest: #{ANDROID_UPLOAD_SHA256}\n" : ''
      end
    end
  end

  def teardown
    AndroidHelpers.define_singleton_method(:checked_command!, @original)
    ENV.delete('ANDROID_HOME')
    FileUtils.remove_entry(@dir)
  end

  def test_signing_uses_temporary_material_and_environment_passwords
    AndroidHelpers.sign_with_private_upload_key!('/tmp/test.apk', @credentials)
    assert_equal %w[git openssl keytool apksigner apksigner], @calls.map { |_, args| File.basename(args.first) }
    @calls.each do |_, args|
      @credentials.values_at('GIT_ACCESS_TOKEN', 'ANDROID_SIGNING_DECRYPTION_PASSWORD', 'ANDROID_UPLOAD_KEYSTORE_PASSWORD').each { |secret| refute args.include?(secret) }
    end
    refute File.exist?(@calls[1][1][@calls[1][1].index('-out') + 1])
  end

  def test_rejects_url_with_embedded_credentials
    @credentials['GIT_URL'] = 'https://user:password@example.test/private'
    assert_raises(RuntimeError) { AndroidHelpers.sign_with_private_upload_key!('/tmp/test.apk', @credentials) }
    assert_empty @calls
  end
end
