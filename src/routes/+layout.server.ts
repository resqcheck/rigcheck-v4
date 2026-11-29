import { userClientFromToken } from '#lib/cookie';

type OrgMember = {
	org_id: string;
	user_id: string;
	username: string;
	display_name: string;
	role: 'admin' | 'supervisor' | 'crew';
	active: boolean;
};

export async function load({ locals }: { locals: { token?: string } }) {
	if (!locals.token) return { me: null };
	const supabase = userClientFromToken(locals.token);
	// RLS: the user's own JWT limits this to their membership rows only.
	const { data: rows } = await supabase.from('org_members').select('*');
	return { me: (rows?.[0] as OrgMember | undefined) ?? null };
}
