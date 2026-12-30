using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace Remote.Integrations.Display;

public enum CertificateDecision
{
    /// <summary>Noch kein Zertifikat gemerkt: dieses wird gemerkt (Vertrauen bei erster Nutzung).</summary>
    FirstUse,
    /// <summary>Noch kein Zertifikat gemerkt, aber genau dieses wurde ausdruecklich bestaetigt (Entscheidung 29: "Vertrauen und anmelden").</summary>
    TrustedFirstUse,
    /// <summary>Dasselbe wie beim letzten Mal.</summary>
    Known,
    /// <summary>Anderes Zertifikat, aber genau dieses wurde ausdruecklich bestaetigt.</summary>
    AcceptedChange,
    /// <summary>Anderes Zertifikat: ablehnen.</summary>
    Changed,
}

public static class CertificatePolicy
{
    /// <summary>Vertrauen auf erste Nutzung: ein geaendertes Zertifikat wird nie stillschweigend akzeptiert.</summary>
    public static CertificateDecision Decide(string? stored, string? accepted, string presented)
    {
        if (string.IsNullOrEmpty(stored))
        {
            return string.Equals(accepted, presented, StringComparison.Ordinal) ? CertificateDecision.TrustedFirstUse : CertificateDecision.FirstUse;
        }

        if (string.Equals(stored, presented, StringComparison.Ordinal))
        {
            return CertificateDecision.Known;
        }

        return string.Equals(accepted, presented, StringComparison.Ordinal) ? CertificateDecision.AcceptedChange : CertificateDecision.Changed;
    }
}

public static class CertificateFingerprint
{
    /// <summary>"SHA256:" und der SHA-256-Wert des Zertifikats als Hex mit Doppelpunkten, wie <c>openssl x509 -noout -fingerprint -sha256</c> ihn schreibt.</summary>
    public static string Of(X509Certificate certificate) => Of(certificate.GetCertHash(HashAlgorithmName.SHA256));

    public static string Of(byte[] sha256) => "SHA256:" + string.Join(':', sha256.Select(b => b.ToString("X2")));
}

/// <summary>
/// Was fuer eine RDP-Verbindung ueber das Zertifikat des Ziels bekannt ist: der gemerkte Fingerabdruck (null: erste Verbindung) und der, den der
/// Benutzer nach einer Warnung ausdruecklich bestaetigt hat. <see cref="Check"/> laeuft im TLS-Handshake, bevor Zugangsdaten gesendet werden;
/// <see cref="CommitAsync"/> schreibt einen neuen oder bestaetigten Fingerabdruck, wenn die Anmeldung geklappt hat (die Bibliothek kennt die Datenbank nicht).
/// <paramref name="forget"/>: the person chose to forget exactly the remembered fingerprint (VNC, the computer offers no TLS any more); this session asks for none, and
/// <see cref="CommitAsync"/> takes it out of the store (<paramref name="remove"/>) once the sign-in worked.
/// </summary>
public sealed class CertificateTrust(string? stored, string? accepted, Func<string, CancellationToken, Task> save, string? forget = null, Func<CancellationToken, Task>? remove = null)
{
    private bool _forgetting = !string.IsNullOrEmpty(stored) && string.Equals(stored, forget, StringComparison.Ordinal);

    /// <summary>Der gemerkte Fingerabdruck dieser Verbindung (null: noch keiner).</summary>
    public string? Stored { get; private set; } = !string.IsNullOrEmpty(stored) && string.Equals(stored, forget, StringComparison.Ordinal) ? null : stored;

    /// <summary>Der Fingerabdruck, den das Ziel zuletzt gezeigt hat.</summary>
    public string? Presented { get; private set; }

    public CertificateDecision? Decision { get; private set; }

    /// <summary>War das gezeigte Zertifikat schon bekannt oder ausdruecklich bestaetigt? Erst dann darf ein Passwort ohne Anmeldung vor der Sitzung hinaus (Entscheidung 29).</summary>
    public bool WasKnown => Decision is CertificateDecision.Known or CertificateDecision.TrustedFirstUse or CertificateDecision.AcceptedChange;

    /// <summary>Darf die Verbindung mit diesem Zertifikat weitergehen?</summary>
    public bool Check(string fingerprint)
    {
        Presented = fingerprint;
        Decision = CertificatePolicy.Decide(Stored, accepted, fingerprint);
        return Decision != CertificateDecision.Changed;
    }

    /// <summary>Der Text fuer das Log, wenn ein Zertifikat gemerkt wurde: "gemerkt" (erste Nutzung, auch die ausdruecklich bestaetigte) oder "ersetzt" (ein anderes als das gemerkte).</summary>
    public static string Describe(CertificateDecision? decision) =>
        decision is null ? "vergessen (vom Benutzer bestätigt)" : decision is CertificateDecision.FirstUse or CertificateDecision.TrustedFirstUse ? "gemerkt" : "ersetzt (vom Benutzer bestätigt)";

    /// <summary>Merkt das gezeigte Zertifikat, wenn es neu oder bestaetigt war. True, wenn etwas geschrieben wurde.</summary>
    public async Task<bool> CommitAsync(CancellationToken ct)
    {
        if (_forgetting && Presented is null && remove is not null)
        {
            await remove(ct).ConfigureAwait(false);
            _forgetting = false;
            return true;
        }

        if (Presented is null || Decision is not (CertificateDecision.FirstUse or CertificateDecision.TrustedFirstUse or CertificateDecision.AcceptedChange))
        {
            return false;
        }

        await save(Presented, ct).ConfigureAwait(false);

        // Das Gespeicherte gilt ab jetzt fuer die ganze Lebenszeit dieses Objekts (auch fuer die erneute Verbindung nach einem RDPGFX-Rueckfall):
        // ein anderes Zertifikat ist dann "geaendert" und nicht wieder "erste Nutzung".
        Stored = Presented;
        Decision = CertificateDecision.Known;
        return true;
    }
}
