/**
 * Custom Discord emojis — replace the placeholder IDs with your actual emoji IDs from the Developer Portal.
 * Format: '<:name:id>' for animated: '<a:name:id>'
 *
 * Get the ID by typing \:emoji_name: in Discord and copying the number, or from Developer Portal > Applications > Emojis.
 */
export const CustomEmoji = {
	// Status / notices (used in ui.ts noticeContainer, noticeMessage, ephemeralNoticeMessage)
	success: '<:capy_success:1578948305881399347>',
	error: '<:capy_error:1578948206287523890>',
	warning: '<:capy_warning:1578948569355001976>',
	info: '<:capy_info:1578948651567288461>',

	// Buttons
	refresh: '<:capy_refresh:1578946678247915541>',      // nowlive.ts "Actualizar"
	location: '<:capy_location:1578947273524777010>',    // leaderboard.ts, champion-ranking.ts "Mi posición"
	prev: '<:capy_prev:1578947803781136404>',            // leaderboard.ts, champion-ranking.ts pagination prev
	next: '<:capy_next:1578947783438766090>',            // leaderboard.ts, champion-ranking.ts pagination next

	// Challenges (used in challenges/service.ts)
	trophy: '<:capy_trophy:1578950486265172090>',        // 🏆 winner
	calendar: '<:capy_calendar:1578950600673202268>',    // 🗓️ nueva semana
	flag: '<:capy_flag:1578950772119437332>',            // 🏁 finish / bonus

	// LFG / Duo buttons (channel messages, not DMs)
	join: '<:capy_join:1578949823086985386>',
	leave: '<:capy_leave:1578950019803906088>',
	delete: '<:capy_delete:1578949898169221181>',

	// Misc
	bug: '<:capy_bug:1578949928829460552>',              // report.ts "Nuevo reporte"
} as const;

export type CustomEmojiKey = keyof typeof CustomEmoji;