import { Component, NgZone, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { ToastComponent } from './components/toast/toast';
import { ThemeService } from './services/theme.service';
import { ConfirmationDialog } from './components/confirmation-dialog/confirmation-dialog';
import { NotificationService } from './services/notification.service';


const PROFILE_URL = "https://github.com/rafscarlet";
const RELEASES_URL = "https://github.com/rafscarlet/Weekly-Task-Manager/releases";
const REPORT_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdZYM7hM0WYVtQMUQ5eDr7YO2PrpP4Ab6ykCeSMvrOhBmfsrw/viewform?usp=pp_url";

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterModule, ToastComponent, ConfirmationDialog
  ],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent implements OnInit, OnDestroy {
  private themeService = inject(ThemeService);
  private notificationService = inject(NotificationService);
  private zone = inject(NgZone);

  //// Updater ////
  readonly updateStatus = signal<UpdateStatus>({ state: 'idle' });
  private offUpdateStatus?: () => void;

  readonly updateBusy = computed(() =>
    ['checking', 'downloading', 'downloaded', 'disabled'].includes(this.updateStatus().state)
  );

  readonly updateView = computed(() => {
    const s = this.updateStatus();
    switch (s.state) {
      case 'checking':
        return { icon: 'sync', text: 'Checking…', title: 'Checking for updates' };
      case 'downloading':
        return { icon: 'download', text: `Downloading ${s.percent ?? 0}%`, title: `Downloading v${s.version}` };
      case 'downloaded':
        return { icon: 'restart_alt', text: `v${s.version} ready`, title: 'Update downloaded, restart to install' };
      case 'up-to-date':
        return {
          icon: 'check_circle',
          text: 'Up to date',
          title: `Last checked ${s.checkedAt ? new Date(s.checkedAt).toLocaleTimeString() : ''}. Click to check again`,
        };
      case 'error':
        return { icon: 'error', text: 'Update failed', title: `${s.message ?? 'Unknown error'}. Click to retry` };
      case 'disabled':
        return { icon: 'block', text: 'Updates off (dev)', title: 'Auto-update only works in the packaged app' };
      default:
        return { icon: 'update', text: 'Check for updates', title: 'Check for updates' };
    }
  });

  checkForUpdates() {
    if (this.updateBusy()) return;
    window.electronUpdater.check();
  }

  readonly releases_url = RELEASES_URL;
  readonly profile_url = PROFILE_URL;

  readonly report_url = signal(REPORT_URL);

  constructor() {
  }

  appVersion = signal('');
  async ngOnInit() {
    if (!window.electronAPI) {
      throw new Error('Electron API is not available');
    }
    const version = await window.electronAPI.getVersion();
    this.appVersion.set(version);
    this.report_url.set(`https://docs.google.com/forms/d/e/1FAIpQLSdZYM7hM0WYVtQMUQ5eDr7YO2PrpP4Ab6ykCeSMvrOhBmfsrw/viewform?usp=pp_url&entry.1350614233=${version}`);

    this.updateStatus.set(await window.electronUpdater.getStatus());
    this.offUpdateStatus = window.electronUpdater.onStatus(status =>
      this.zone.run(() => this.updateStatus.set(status))
    );

    await this.notificationService.checkNotificationSupport();
    await this.notificationService.start();
  }

  ngOnDestroy() {
    this.offUpdateStatus?.();
  }
}