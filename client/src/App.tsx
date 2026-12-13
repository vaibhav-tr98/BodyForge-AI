import { RouterProvider } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { Toaster } from "react-hot-toast";
import { router } from "./routes/AppRouter";

function App() {
  return (
    <MotionConfig reducedMotion="user">
      <Toaster position="top-center" />
      <RouterProvider router={router} />
    </MotionConfig>
  );
}

export default App;
