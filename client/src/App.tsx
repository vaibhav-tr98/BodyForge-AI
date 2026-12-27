import { RouterProvider } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { Toaster } from "react-hot-toast";
import { router } from "./routes/AppRouter";
import NativeAppBridge from "./components/native/NativeAppBridge";
import NutritionSyncBridge from "./components/nutrition/NutritionSyncBridge";

function App() {
  return (
    <MotionConfig reducedMotion="user">
      <NativeAppBridge />
      <NutritionSyncBridge />
      <Toaster position="top-center" />
      <RouterProvider router={router} />
    </MotionConfig>
  );
}

export default App;
