// The moved engine tests found the engine through the parent namespace of their old home; they now live under Remote.Tests.Engine.
global using Remote.Integrations;
global using Remote.Integrations.Display;
global using Remote.Integrations.Display.Rdp;
global using Remote.Integrations.Display.Rdp.Channels;
global using Remote.Integrations.Display.Rdp.Drive;
global using Remote.Integrations.Display.Rdp.Graphics;
global using Remote.Integrations.Display.Rdp.Orders;
global using Remote.Integrations.Display.Rdp.Security;
global using Remote.Integrations.Display.Refine;
global using Remote.Integrations.Display.Video;
global using Remote.Integrations.Display.Video.Vaapi;
global using Remote.Integrations.Display.Vnc;
global using Remote.Integrations.Ssh;
// The old tests also wrote partly qualified names (Rdp.RdpOptions, Video.VideoCodec); these aliases keep them working.
global using Rdp = Remote.Integrations.Display.Rdp;
global using Graphics = Remote.Integrations.Display.Rdp.Graphics;
global using Video = Remote.Integrations.Display.Video;
global using Vnc = Remote.Integrations.Display.Vnc;
global using Drive = Remote.Integrations.Display.Rdp.Drive;
