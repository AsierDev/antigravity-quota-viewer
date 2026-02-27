/**
 * Tests for platform strategies
 */

import { WindowsStrategy, WslWindowsStrategy } from '../platformStrategies';

describe('WindowsStrategy', () => {
  it('should build PowerShell process list command with configured executable', () => {
    const strategy = new WindowsStrategy('powershell.exe');
    const cmd = strategy.getProcessListCommand('language_server_windows_x64.exe');

    expect(cmd).toContain('powershell.exe -NoProfile -Command');
    expect(cmd).toContain("name='language_server_windows_x64.exe'");
    expect(cmd).toContain('ConvertTo-Json -Compress');
  });

  it('should parse csrf token with alphanumeric characters', () => {
    const strategy = new WindowsStrategy();
    const stdout = JSON.stringify({
      ProcessId: 1234,
      CommandLine:
        'C:\\\\Antigravity\\\\language_server_windows_x64.exe --app_data_dir antigravity --extension_server_port=42100 --csrf_token=AbC123-Token'
    });

    const info = strategy.parseProcessInfo(stdout);

    expect(info).not.toBeNull();
    expect(info?.pid).toBe(1234);
    expect(info?.extensionPort).toBe(42100);
    expect(info?.csrfToken).toBe('AbC123-Token');
  });

  it('should build port command with configured netstat and findstr', () => {
    const strategy = new WindowsStrategy('powershell', 'netstat.exe', 'findstr.exe');
    const cmd = strategy.getPortListCommand(1234);

    expect(cmd).toBe('netstat.exe -ano | findstr.exe "1234"');
  });

  it('should parse listening port even with localized state text', () => {
    const strategy = new WindowsStrategy();
    const stdout = '  TCP    127.0.0.1:42101    0.0.0.0:0    ESCUCHANDO    34567';
    const ports = strategy.parseListeningPorts(stdout);

    expect(ports).toEqual([42101]);
  });
});

describe('WslWindowsStrategy', () => {
  it('should use .exe commands required by WSL shell', () => {
    const strategy = new WslWindowsStrategy();
    const processCmd = strategy.getProcessListCommand('language_server_windows_x64.exe');
    const portCmd = strategy.getPortListCommand(4321);

    expect(processCmd).toContain('powershell.exe -NoProfile -Command');
    expect(portCmd).toBe('netstat.exe -ano | findstr.exe "4321"');
  });
});
