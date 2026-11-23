// Solo para PC: TinyGPSPlus 1.0.x espera que Arduino provea millis().
#include <chrono>
unsigned long millis() {
  using namespace std::chrono;
  return (unsigned long)duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count();
}
