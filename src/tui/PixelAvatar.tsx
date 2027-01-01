import { memo } from 'react';
import { Box, Text } from 'ink';
import Image from 'ink-picture';

type PixelAvatarProps = {
	url?: string | null;
	size?: number;
	/**
	 * Cambia cuando el avatar puede haberse movido de lugar (terminal redimensionada, texto de al lado más ancho o angosto).
	 *
	 * ink-picture solo recalcula la posición del sixel cuando el componente se vuelve a renderizar, y como este componente está
	 * memoizado, hay que forzar ese render a mano con esta prop. Va de la mano con `pollIntervalMs` en `index.tsx`.
	 */
	layoutKey?: string;
};

export const PixelAvatar = memo(function PixelAvatar({ url, size = 12 }: PixelAvatarProps) {
	const height = Math.ceil(size / 2);
	const isKitty = process.env.TERM_PROGRAM === 'kitty' || process.env.TERM?.includes('kitty') === true;

	if (!url || isKitty) {
		return (
			<Box width={size} height={height} borderStyle="round" borderColor="gray" alignItems="center" justifyContent="center">
				<Text color="gray">BOT</Text>
			</Box>
		);
	}

	return <Image src={url} width={size} height={height} objectFit="cover" protocol="sixel" alt="" />;
});
