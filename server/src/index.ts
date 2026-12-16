import { createApp } from "./app";

const PORT = 4000;

createApp().listen(PORT, (error) => {
  if (error) throw error;
  console.log(`server listening on http://localhost:${PORT}`);
});
