const paths = {
  Edit: "M4 16 17 3a2.83 2.83 0 0 1 4 4L8 20l-5 1Z M15 5l4 4",
  Grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  Camera: "M3 6h4l2-3h6l2 3h4q1 0 1 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 1-2ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",

  Translate: "M2 5h12M8 2v3M12 5Q11 12 3 16M5 8q2 4 6 6M12 22l5-13 5 13M14 18h6",
  Wellbeing: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2",
  Home: "M3 10 12 2l9 8v11h-6v-7H9v7H3Z",
  Explore: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM16.5 7.5l-3 6-6 3 3-6Z",
  Messages: "M22 12a10 10 0 0 1-10 10 11 11 0 0 1-5-1.3L2 22l1.4-5A10 10 0 1 1 22 12ZM6 14l4-4 4 3 4-4",
  Create: "M8 2h8q6 0 6 6v8q0 6-6 6H8q-6 0-6-6V8q0-6 6-6ZM12 7v10M7 12h10",
  Profile: "M17 7a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM3 22a9 8 0 0 1 18 0Z",
  Logout: "M10 3H3v18h7M9 12h13m-5-5 5 5-5 5",
  Like: "M12 21C-8 8 6-3 12 6 18-3 32 8 12 21Z",
  Comment: "M22 12a10 10 0 1 0-5 8.7L22 22l-1.3-5A10 10 0 0 0 22 12Z",
};

export default function Icon({ name, filled }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="25" height="25"
    fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.85"
    strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
