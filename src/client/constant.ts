import { Duration } from 'effect'

export const SAVE_DELAY = Duration.millis(700)
export const RETRY_DELAY = Duration.seconds(4)
export const SAVED_NOTICE_DURATION = Duration.millis(1500)
export const REFRESH_INTERVAL = Duration.seconds(15)
export const HEARTBEAT_INTERVAL = Duration.seconds(30)
export const LIVE_CONNECT_TIMEOUT = Duration.seconds(5)
export const MAX_RECONNECT_DELAY_SECONDS = 30
