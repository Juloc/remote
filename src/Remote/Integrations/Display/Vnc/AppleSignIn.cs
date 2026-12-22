// MIT, Copyright (c) 2026 Matthix, see NOTICE.md
//
// EXCEPTION TO C-13 (docs/DECISIONS.md 37, the owner, 22 Dec): the Diffie-Hellman exchange of the Mac sign-in is computed here with BigInteger.ModPow.
// It is for this sign-in (RFB security type 30) only: NO other code may use it, and no other own cryptography is allowed. MD5, AES and the random
// numbers are those of .NET. The exchange is not authenticated: someone in the middle can read the user name and the password.
using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using Remote.Integrations.Display.Rdp;

namespace Remote.Integrations.Display.Vnc;

// "Apple Remote Desktop" (security type 30): the server sends a generator, a prime and its public key. Both sides agree on a secret the
// Diffie-Hellman way, its MD5 is the AES key under which the user name and the password travel (64 bytes each, ended by a zero, the rest noise);
// the client's public key follows. The numbers come from a foreign server and are checked before they are used.
internal static class AppleSignIn
{
    public const int MinKeyBytes = 64, MaxKeyBytes = 512;
    public const int FieldBytes = 64, MaxCredentialBytes = FieldBytes - 1;

    public static void CheckKeyLength(int bytes)
    {
        if (bytes is < MinKeyBytes or > MaxKeyBytes)
        {
            throw new RdpException($"The VNC server asks for a key of {bytes} bytes for the Mac sign-in; Remote takes {MinKeyBytes} to {MaxKeyBytes}.");
        }
    }

    // The message the client sends back: the encrypted credentials, then its public key, as long as the prime.
    // random is only replaced by tests, to compare with values computed elsewhere.
    public static byte[] Answer(int generator, ReadOnlySpan<byte> prime, ReadOnlySpan<byte> serverKey, string userName, string password, Action<byte[]>? random = null)
    {
        random ??= static bytes => RandomNumberGenerator.Fill(bytes);
        var size = prime.Length;
        CheckKeyLength(size);
        var modulus = new BigInteger(prime, isUnsigned: true, isBigEndian: true);
        var theirs = new BigInteger(serverKey, isUnsigned: true, isBigEndian: true);
        // a public key of 0, 1 or p-1 would make the shared secret known to anyone who listens
        if (generator < 2 || prime[0] == 0 || modulus.IsEven || serverKey.Length != size || theirs < 2 || theirs > modulus - 2)
        {
            throw new RdpException("The VNC server sent numbers for the Mac sign-in that no safe key can be agreed on with; nothing was sent.");
        }

        var user = Encoding.UTF8.GetBytes(userName);
        var word = Encoding.UTF8.GetBytes(password);
        var secretBytes = new byte[size];
        var block = new byte[2 * FieldBytes];
        byte[]? shared = null, key = null;
        try
        {
            // never cut: a cut password is a wrong password
            if (user.Length > MaxCredentialBytes || word.Length > MaxCredentialBytes)
            {
                throw new RdpException($"The Mac sign-in takes a user name and a password of at most {MaxCredentialBytes} bytes each (letters like umlauts count twice or more); this one is longer. Nothing was sent.");
            }

            random(secretBytes);
            var secret = new BigInteger(secretBytes, isUnsigned: true, isBigEndian: true);
            shared = Padded(BigInteger.ModPow(theirs, secret, modulus), size);
            key = MD5.HashData(shared);

            random(block);
            user.CopyTo(block, 0);
            block[user.Length] = 0;
            word.CopyTo(block, FieldBytes);
            block[FieldBytes + word.Length] = 0;

            var answer = new byte[block.Length + size];
            using (var aes = Aes.Create())
            {
                aes.Key = key;
                aes.EncryptEcb(block, answer.AsSpan(0, block.Length), PaddingMode.None);
            }

            Padded(BigInteger.ModPow(generator, secret, modulus), size).CopyTo(answer, block.Length);
            return answer;
        }
        finally
        {
            // (the BigInteger copy of the secret cannot be cleared: it is immutable)
            CryptographicOperations.ZeroMemory(user);
            CryptographicOperations.ZeroMemory(word);
            CryptographicOperations.ZeroMemory(secretBytes);
            CryptographicOperations.ZeroMemory(block);
            CryptographicOperations.ZeroMemory(shared);
            CryptographicOperations.ZeroMemory(key);
        }
    }

    // A number as the protocol carries it: most significant byte first, as long as the prime.
    private static byte[] Padded(BigInteger value, int size)
    {
        var result = new byte[size];
        var length = value.GetByteCount(isUnsigned: true);
        value.TryWriteBytes(result.AsSpan(size - length), out _, isUnsigned: true, isBigEndian: true);
        return result;
    }
}
