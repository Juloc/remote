using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Ssh;

namespace Remote.Workers;

/// <summary>Sweeps the tickets that nobody redeemed (screen, terminal and clipboard downloads; a swept download is closed so its clipboard bridge is free) out of the server's memory every 15 seconds (a ticket lives 30 seconds, and a person may hold only a few open).</summary>
public sealed class TicketSweepWorker(ScreenTickets screenTickets, SshTickets sshTickets, ScreenRelay relay) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        try { while (await timer.WaitForNextTickAsync(stoppingToken).ConfigureAwait(false)) { screenTickets.Sweep(); sshTickets.Sweep(); relay.SweepDownloads(); } }
        catch (OperationCanceledException) { /* the end */ }
    }
}
