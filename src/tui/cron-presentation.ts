export type CronCategory = 'VERIFICATION' | 'LEAGUE DATA' | 'AUTOMATION';

export interface CronPresentation {
	title: string;
	description: string;
	category: CronCategory;
}

export const CRON_PRESENTATION: Record<string, CronPresentation> = {
	'verification-poll': {
		title: 'Verification polling',
		description: 'Checks pending Riot icon challenges and expires abandoned ones.',
		category: 'VERIFICATION'
	},
	'riot-champion-catalog-refresh': {
		title: 'Champion catalog refresh',
		description: 'Updates the League champion catalog and Data Dragon version.',
		category: 'LEAGUE DATA'
	},
	'riot-champion-mastery-sync': {
		title: 'Champion mastery sync',
		description: 'Synchronizes champion mastery data for linked accounts.',
		category: 'LEAGUE DATA'
	},
	'riot-match-history-sync': {
		title: 'Match history sync',
		description: 'Keeps recent match history up to date for linked accounts.',
		category: 'LEAGUE DATA'
	},
	'riot-match-backfill': {
		title: 'Match history backfill',
		description: 'Fetches older matches to progressively build player history.',
		category: 'LEAGUE DATA'
	},
	'player-automation': {
		title: 'Player automation',
		description: 'Re-evaluates player statistics, lane and role assignments.',
		category: 'AUTOMATION'
	}
};

export const CRON_CATEGORIES: CronCategory[] = ['VERIFICATION', 'LEAGUE DATA', 'AUTOMATION'];

export function getCronPresentation(name: string): CronPresentation {
	return (
		CRON_PRESENTATION[name] ?? {
			title: name.replace(/[-_]/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase()),
			description: 'Scheduled background task.',
			category: 'AUTOMATION'
		}
	);
}

export function humanizeCronExpression(expression: string): string {
	const fields = expression.trim().split(/\s+/);

	if (fields.length !== 6) return expression;

	const [seconds, minutes, hours, dayOfMonth, month, dayOfWeek] = fields;

	if (seconds?.startsWith('*/') && minutes === '*' && hours === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
		const interval = Number(seconds.slice(2));
		return `Every ${interval} seconds`;
	}

	if (seconds === '0' && minutes?.startsWith('*/') && hours === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
		const interval = Number(minutes.slice(2));
		return `Every ${interval} minutes`;
	}

	if (seconds === '0' && minutes === '0' && hours?.startsWith('*/') && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
		const interval = Number(hours.slice(2));
		return `Every ${interval} hours`;
	}

	return expression;
}
