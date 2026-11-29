import type { Handle } from '@sveltejs/kit/hooks';

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get('sb-access-token') ?? '';
	(event.locals as { token?: string }).token = token;
	return resolve(event);
};
