export interface StarterTemplate {
  id: string
  name: string
  subject_template: string
  body_html: string
  body_text: string
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'starter-math-club-advisor-intro',
    name: 'Math Club Advisor Intro',
    subject_template: 'Introduction for math club advisors at {{organization}}',
    body_html: `<p>Hi {{first_name}},</p>
<p>I am reaching out from TMAS Academy about math club support for {{organization}}. We partner with schools on AMC preparation, MATHCOUNTS, and weekly enrichment sessions led by experienced coaches.</p>
<p>Would you be open to a brief call next week to share what we offer and hear what your students need?</p>
<p>Thank you for considering it.</p>
<p>Best regards,<br />TMAS Academy Outreach</p>
<hr />
<p style="font-size: 12px; color: #666;">If you would rather not receive these messages, you can <a href="{{unsubscribe_url}}">unsubscribe here</a>.</p>`,
    body_text: `Hi {{first_name}},

I am reaching out from TMAS Academy about math club support for {{organization}}. We partner with schools on AMC preparation, MATHCOUNTS, and weekly enrichment sessions led by experienced coaches.

Would you be open to a brief call next week to share what we offer and hear what your students need?

Thank you for considering it.

Best regards,
TMAS Academy Outreach

---
If you would rather not receive these messages, unsubscribe here: {{unsubscribe_url}}`,
  },
  {
    id: 'starter-free-ap-amc-study-guides',
    name: 'Free AP & AMC Study Guides',
    subject_template: 'Study guides for AP and AMC students at {{organization}}',
    body_html: `<p>Hi {{first_name}},</p>
<p>TMAS Academy has prepared study guides to support AP Calculus and AMC students at {{organization}}. The guides cover key topics, worked examples, and practice problems your students can use between classes.</p>
<p>If these would be useful for your students, I would be glad to share a copy for your review.</p>
<p>Best regards,<br />TMAS Academy Outreach</p>
<hr />
<p style="font-size: 12px; color: #666;">If you would rather not receive these messages, you can <a href="{{unsubscribe_url}}">unsubscribe here</a>.</p>`,
    body_text: `Hi {{first_name}},

TMAS Academy has prepared study guides to support AP Calculus and AMC students at {{organization}}. The guides cover key topics, worked examples, and practice problems your students can use between classes.

If these would be useful for your students, I would be glad to share a copy for your review.

Best regards,
TMAS Academy Outreach

---
If you would rather not receive these messages, unsubscribe here: {{unsubscribe_url}}`,
  },
  {
    id: 'starter-free-live-review-session',
    name: 'Free Live Review Session',
    subject_template: 'Live review session invitation for {{organization}}',
    body_html: `<p>Hi {{first_name}},</p>
<p>TMAS Academy is hosting a live online review session for students at {{organization}}. Instructors will walk through common problem types and answer student questions in real time.</p>
<p>Reply to this email if you would like details on dates and how to share the session with your students.</p>
<p>Best regards,<br />TMAS Academy Outreach</p>
<hr />
<p style="font-size: 12px; color: #666;">If you would rather not receive these messages, you can <a href="{{unsubscribe_url}}">unsubscribe here</a>.</p>`,
    body_text: `Hi {{first_name}},

TMAS Academy is hosting a live online review session for students at {{organization}}. Instructors will walk through common problem types and answer student questions in real time.

Reply to this email if you would like details on dates and how to share the session with your students.

Best regards,
TMAS Academy Outreach

---
If you would rather not receive these messages, unsubscribe here: {{unsubscribe_url}}`,
  },
]

export const starterTemplates = STARTER_TEMPLATES

export default STARTER_TEMPLATES
