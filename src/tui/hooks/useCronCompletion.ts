import { useEffect, useRef, useState } from 'react';
import type { CronJobSnapshot } from '../../lib/scheduler.js';
import { getCronPresentation } from '../cron-presentation.js';
import { formatDuration } from '../data.js';
import type { CompletionMessage } from '../types.js';

/** Detecta cuándo termina un cron y devuelve el mensaje que se muestra en la burbuja y la línea de actividad. */
export function useCronCompletion(crons: CronJobSnapshot[]): CompletionMessage | null {
	const [completion, setCompletion] = useState<CompletionMessage | null>(null);
	const previousCronStates = useRef(new Map<string, boolean>());
	const completionSequence = useRef(0);

	useEffect(() => {
		for (const job of crons) {
			const wasRunning = previousCronStates.current.get(job.name) ?? false;

			if (wasRunning && !job.running && job.lastStatus !== 'skipped') {
				const success = job.lastStatus === 'success';
				const duration = job.lastDurationMs ?? 0;
				const title = getCronPresentation(job.name).title;

				setCompletion({
					id: ++completionSequence.current,
					success,
					text: success ? `${title} cooked in ${formatDuration(duration / 1_000)}. Nicely done.` : `${title} failed. Check the logs.`
				});
			}

			previousCronStates.current.set(job.name, job.running);
		}
	}, [crons]);

	useEffect(() => {
		if (!completion) return;

		const timer = setTimeout(() => {
			setCompletion(null);
		}, 8_000);

		return () => clearTimeout(timer);
	}, [completion?.id]);

	return completion;
}
