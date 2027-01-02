// The session reports these failures itself, with no feature to format them.
// The English text is the diagnostic. Display code translates by the key.
export const noticeIssues = {
	view: "The save view couldn’t be refreshed. Please reopen the save.",
	command: "The action couldn’t be completed. Please try again.",
} as const;
export type NoticeIssue = keyof typeof noticeIssues;
