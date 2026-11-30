import { fail, redirect } from '@sveltejs/kit';
import { signUp } from '#lib/actions/agency';

export const actions = {
	default: async ({ request, cookies }) => {
		const formData = await request.formData();
		const result = await signUp(formData, (token) => {
			cookies.set('sb-access-token', token, {
				path: '/',
				httpOnly: true,
				sameSite: 'lax',
				maxAge: 3600
			});
		});
		if (result.state === 'success') {
			redirect(303, '/home');
		}
		return fail(400, { errors: result.errors } as { errors?: string[] });
	}
};
