export {}

declare global {
    type UpdateState =
        | 'idle'        // packaged app, no check has run yet
        | 'disabled'    // dev build: electron-updater is not set up
        | 'checking'
        | 'downloading'
        | 'downloaded'
        | 'up-to-date'
        | 'error';

    interface UpdateStatus {
        state: UpdateState;
        version?: string;
        percent?: number;
        message?: string;
        checkedAt?: number;
    }

    interface Window {
        electronAPI: {
            getVersion: () => Promise<string>;
        };
        electronUpdater: {
            getStatus: () => Promise<UpdateStatus>;
            check: () => Promise<UpdateStatus>;
            onStatus: (callback: (status: UpdateStatus) => void) => () => void;
        };
    }
}
