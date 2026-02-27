/**
 * Process Detector Service
 * Detects Antigravity's language server process and extracts connection info
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import * as https from 'https';
import * as process from 'process';
import * as os from 'os';
import { ProcessInfo, PlatformStrategy } from '../types';
import { WindowsStrategy, WslWindowsStrategy, UnixStrategy } from './platformStrategies';

const execAsync = promisify(exec);

export class ProcessDetector {
  private strategy: PlatformStrategy;
  private processName: string;
  private fallbackDetectors: Array<{ strategy: PlatformStrategy; processName: string }> = [];

  private isWsl(): boolean {
    if (process.platform !== 'linux') {
      return false;
    }

    return Boolean(
      process.env.WSL_DISTRO_NAME ||
      process.env.WSL_INTEROP ||
      os.release().toLowerCase().includes('microsoft')
    );
  }

  constructor() {
    if (process.platform === 'win32') {
      this.strategy = new WindowsStrategy();
      this.processName = 'language_server_windows_x64.exe';
      this.fallbackDetectors.push({
        strategy: this.strategy,
        processName: '*'
      });
    } else if (process.platform === 'darwin') {
      this.strategy = new UnixStrategy('darwin');
      this.processName = `language_server_macos${process.arch === 'arm64' ? '_arm' : ''}`;
      this.fallbackDetectors.push({
        strategy: this.strategy,
        processName: '*'
      });
    } else {
      this.strategy = new UnixStrategy('linux');
      this.processName = 'language_server_linux';
      this.fallbackDetectors.push({
        strategy: this.strategy,
        processName: '*'
      });
      if (this.isWsl()) {
        const wslStrategy = new WslWindowsStrategy();
        this.fallbackDetectors.push(
          { strategy: wslStrategy, processName: 'language_server_windows_x64.exe' },
          { strategy: wslStrategy, processName: 'language_server_windows_arm64.exe' },
          { strategy: wslStrategy, processName: 'language_server.exe' },
          { strategy: wslStrategy, processName: '*' }
        );
      }
    }
  }

  /**
   * Detect Antigravity process and return connection info
   */
  async detect(maxRetries = 3): Promise<ProcessInfo | null> {
    const detectors = [
      { strategy: this.strategy, processName: this.processName },
      ...this.fallbackDetectors
    ];

    for (let i = 0; i < maxRetries; i++) {
      for (const detector of detectors) {
        try {
          const cmd = detector.strategy.getProcessListCommand(detector.processName);
          console.log(`[ProcessDetector] Executing: ${cmd}`);
          
          const { stdout } = await execAsync(cmd, { timeout: 5000 });
          const info = detector.strategy.parseProcessInfo(stdout);

          if (info) {
            const ports = await this.getListeningPorts(info.pid, detector.strategy);
            console.log(`[ProcessDetector] Found ports: ${ports.join(', ')}`);

            if (ports.length > 0) {
              const validPort = await this.findWorkingPort(ports, info.csrfToken);
              
              if (validPort) {
                console.log(`[ProcessDetector] Valid port found: ${validPort}`);
                return {
                  pid: info.pid,
                  extensionPort: info.extensionPort,
                  connectPort: validPort,
                  csrfToken: info.csrfToken
                };
              }
            }
          }
        } catch (error) {
          console.error(`[ProcessDetector] Attempt ${i + 1} failed:`, error);
        }
      }

      // Wait before retry
      if (i < maxRetries - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }

    return null;
  }

  /**
   * Get listening ports for a process
   */
  private async getListeningPorts(pid: number, strategy: PlatformStrategy = this.strategy): Promise<number[]> {
    try {
      const cmd = strategy.getPortListCommand(pid);
      const { stdout } = await execAsync(cmd, { timeout: 3000 });
      return strategy.parseListeningPorts(stdout);
    } catch {
      return [];
    }
  }

  /**
   * Find a working port by testing the API
   */
  private async findWorkingPort(ports: number[], csrfToken: string): Promise<number | null> {
    for (const port of ports) {
      if (await this.testPort(port, csrfToken)) {
        return port;
      }
    }
    return null;
  }

  /**
   * Test if a port responds to the Antigravity API
   */
  private testPort(port: number, csrfToken: string): Promise<boolean> {
    return new Promise(resolve => {
      const options: https.RequestOptions = {
        hostname: '127.0.0.1',
        port,
        path: '/exa.language_server_pb.LanguageServerService/GetUnleashData',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Codeium-Csrf-Token': csrfToken,
          'Connect-Protocol-Version': '1'
        },
        rejectUnauthorized: false,
        timeout: 1000
      };

      const req = https.request(options, res => {
        resolve(res.statusCode === 200);
      });

      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });

      req.write(JSON.stringify({ wrapper_data: {} }));
      req.end();
    });
  }
}
