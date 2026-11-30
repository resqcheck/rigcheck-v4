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
	// RLS: the user's own JWT limits this to their membership rows. An
	// org's admin rows are readable by every member, so the banner must
	// use the caller's own row, not an arbitrary row from the org.
	const { data: meUser } = await supabase.auth.getUser();
	const myUserId = meUser.user?.id;
	const { data: rows } = myUserId
		? await supabase.from('org_members').select('*').eq('user_id', myUserId)
		: { data: undefined };
	return { me: (rows?.[0] as OrgMember | undefined) ?? null };
}
